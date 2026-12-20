import { requireAdmin, ScaffoldError, type ActivityLogger, type ActorScope, type Clock, type IdGenerator, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { resolveSpace } from "../runner-space/space-ref.js";
import { SANDBOX_NAME_RULE, sandboxName } from "./sandbox-name.js";
import { LIST_SANDBOXES_HINT, resolveSandbox } from "./sandbox-ref.js";
import type { SandboxTaskerServices } from "./sandbox-services.port.js";
import type { SandboxSettings } from "./sandbox-settings.js";
import type { SandboxApplyDTO, SandboxDTO } from "./sandbox.dto.js";
import type { SandboxRepository } from "./sandbox.repository.js";
import type { ApplySandboxInput, CreateSandboxInput, UpdateSandboxInput } from "./sandbox.shapes.js";
import type { SandboxDefinitionsTable } from "./sandbox.table.js";
import { jsonList, jsonSettings, type SandboxView } from "./sandbox-view.js";

/** The list fields, in the order edits name them. */
const LISTS = ["repos", "toolchain", "setup", "allowlist", "secrets"] as const;
/** Lists whose entries are a set: repeats are dropped, the first place kept. */
const SETS = new Set<string>(["repos", "toolchain", "allowlist", "secrets"]);

const dedupe = (items: readonly string[]) => [...new Set(items)];
/** Hostnames are stored lowercase (the shape lowercases them too). */
const lower = (s: string) => s.toLowerCase();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What an edit writes: each field given replaces the stored one (spaces by reference); undefined keeps it. */
interface EditTarget {
  description?: string | null;
  image?: string | null;
  spaces?: readonly string[];
  repos?: readonly string[];
  toolchain?: readonly string[];
  setup?: readonly string[];
  allowlist?: readonly string[];
  secrets?: readonly string[];
  /** The new settings from the stored ones; undefined (or returning undefined) keeps them. */
  settings?: (was: Partial<SandboxSettings>) => Partial<SandboxSettings> | undefined;
}

/**
 * Sandbox definitions (docs/suite/runner.md §2, decisions.md D83): what a sandbox is made from, its
 * repos, image, setup, firewall allowlist, the names of the secrets it needs and its runner settings.
 * Admins create and edit them (`requireAdmin`), over HTTP and the CLI, not MCP; anyone signed in reads
 * them, since a runner reads its settings with its own (member's) token. `apply` is the declarative
 * write (D90): a whole definition, created or made to match. Every edit that changes
 * something moves `version` up by one and is logged under the definition's `sandbox://sbx_...`
 * subject with what changed. Spaces are named by key and stored by id; reading one goes through
 * Tasker's services passed in at call time (`tasker`), so the view runs outside any transaction.
 */
export class SandboxService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: SandboxRepository,
    private readonly view: SandboxView,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly links: LinkRegistry,
  ) {}

  /** Every definition, by name. */
  async list(tasker: SandboxTaskerServices): Promise<SandboxDTO[]> {
    return this.view.many(tasker, await this.rows.all(this.db));
  }

  /** One definition, by name, id or `sandbox://` link. */
  async get(tasker: SandboxTaskerServices, sandbox: string): Promise<SandboxDTO> {
    return this.view.one(tasker, await resolveSandbox(this.rows, this.db, sandbox));
  }

  /** Creates a definition at version 1, admin-only. CONFLICT when the name is taken. */
  async create(tasker: SandboxTaskerServices, input: CreateSandboxInput): Promise<SandboxDTO> {
    requireAdmin(this.scope, "Creating a sandbox definition", "scaffold-admin sandbox apply --file <definition>.json");
    const name = sandboxName(input.name);
    const row = await this.db.transaction().execute(async (trx) => {
      const row = await this.insert(trx, name, input);
      if (!row) {
        throw new ScaffoldError("CONFLICT", `Sandbox definition "${name}" already exists.`, `Edit it instead (PATCH /api/sandboxes/${name}, or PUT /api/sandboxes/${name} / scaffold-admin sandbox apply --file <definition>.json with the whole definition), or choose another name.`);
      }
      return row;
    });
    return this.view.one(tasker, row);
  }

  /**
   * Edits a definition, admin-only: each field given replaces the stored one, `settings` is merged
   * (null puts a setting back to its default). When anything changed, `version` goes up by one and
   * the edit is logged with the fields it changed; otherwise nothing is written. `expected_version`
   * makes it CONFLICT when the definition moved on since the caller read it.
   */
  async update(tasker: SandboxTaskerServices, sandbox: string, input: UpdateSandboxInput): Promise<SandboxDTO> {
    requireAdmin(this.scope, "Editing a sandbox definition", `PATCH /api/sandboxes/${sandbox}, or scaffold-admin sandbox apply --file <definition>.json`);
    const row = await this.db.transaction().execute(async (trx) => {
      const before = await this.locked(trx, await resolveSandbox(this.rows, trx, sandbox), input.expected_version);
      const settings = (was: Partial<SandboxSettings>) => {
        if (input.settings === undefined) return undefined;
        const next: Partial<SandboxSettings> = { ...was };
        for (const [k, v] of Object.entries(input.settings) as [keyof SandboxSettings, unknown][]) {
          if (v === null) delete next[k];
          else if (v !== undefined) (next as Record<string, unknown>)[k] = v;
        }
        return next;
      };
      return (await this.edit(trx, before, { ...input, settings }, "edited")).row;
    });
    return this.view.one(tasker, row);
  }

  /**
   * Makes the stored definition match a whole definition (a file such as sandbox/definition.json),
   * admin-only (decisions.md D90): creates it at version 1 when no definition has the name; otherwise
   * every field the input leaves out goes back to its default and `settings` is replaced whole. As
   * with `update`, a change moves `version` up by one and is logged with what changed, and nothing is
   * written when the stored definition already matches. `expected_version` makes it CONFLICT when
   * the definition moved on (or doesn't exist yet). `at` is the name from the request path (PUT), which
   * a name in the input must equal.
   */
  async apply(tasker: SandboxTaskerServices, input: ApplySandboxInput, at?: string): Promise<SandboxApplyDTO> {
    requireAdmin(this.scope, "Applying a sandbox definition", "scaffold-admin sandbox apply --file <definition>.json");
    const name = this.applyName(input.name, at);
    const out = await this.db.transaction().execute(async (trx) => {
      const found = await this.rows.byName(trx, name);
      if (!found) {
        if (input.expected_version !== undefined) {
          throw new ScaffoldError("CONFLICT", `Sandbox definition "${name}" doesn't exist, so it isn't at version ${input.expected_version}.`, "Leave out expected_version to create it, or check the name (GET /api/sandboxes lists them).");
        }
        const row = await this.insert(trx, name, input);
        if (!row) throw new ScaffoldError("CONFLICT", `Sandbox definition "${name}" was created while applying it.`, "Apply the file again: it now updates the stored definition.");
        return { outcome: "created" as const, from: null, row, changes: {} };
      }
      const before = await this.locked(trx, found, input.expected_version);
      const target: EditTarget = {
        description: input.description ?? null,
        image: input.image ?? null,
        spaces: input.spaces ?? [],
        repos: input.repos ?? [],
        toolchain: input.toolchain ?? [],
        setup: input.setup ?? [],
        allowlist: input.allowlist ?? [],
        secrets: input.secrets ?? [],
        settings: () => input.settings ?? {},
      };
      const { row, changes } = await this.edit(trx, before, target, "applied");
      return { outcome: row === before ? ("unchanged" as const) : ("updated" as const), from: before.version, row, changes };
    });
    return { outcome: out.outcome, from_version: out.from, changes: out.changes, sandbox: await this.view.one(tasker, out.row) };
  }

  /** The name `apply` writes: the input's or the path's, which must agree. VALIDATION without either. */
  private applyName(given: string | undefined, at: string | undefined): string {
    const fromPath = at === undefined ? undefined : sandboxName(at);
    const fromInput = given === undefined ? undefined : sandboxName(given);
    if (fromPath && fromInput && fromPath !== fromInput) {
      throw new ScaffoldError("VALIDATION", `The body names sandbox definition "${fromInput}", but the path names "${fromPath}".`, `Send it to PUT /api/sandboxes/${fromInput}, or leave "name" out of the body. A definition's name never changes (decisions.md D83 (1)).`);
    }
    const name = fromPath ?? fromInput;
    if (!name) throw new ScaffoldError("VALIDATION", "The definition has no name.", `Add "name" to the file (${SANDBOX_NAME_RULE}), e.g. as in sandbox/definition.json.`);
    return name;
  }

  /** Inserts a new definition at version 1 and logs it; undefined when the name is taken. */
  private async insert(trx: Db, name: string, input: Omit<CreateSandboxInput, "name">): Promise<SandboxDefinitionsTable | undefined> {
    const now = this.clock.now();
    const me = this.scope.actor.id;
    const row: SandboxDefinitionsTable = {
      id: this.ids.newId("sbx"),
      name,
      version: 1,
      description: input.description ?? null,
      space_ids: JSON.stringify(await this.spaceIds(trx, input.spaces ?? [])),
      repos: JSON.stringify(dedupe(input.repos ?? [])),
      image: input.image ?? null,
      toolchain: JSON.stringify(dedupe(input.toolchain ?? [])),
      setup: JSON.stringify(input.setup ?? []),
      allowlist: JSON.stringify(dedupe((input.allowlist ?? []).map(lower))),
      secrets: JSON.stringify(dedupe(input.secrets ?? [])),
      settings: JSON.stringify(input.settings ?? {}),
      created_by: me,
      created_at: now,
      updated_by: me,
      updated_at: now,
    };
    if (!(await this.rows.insert(trx, row))) return undefined;
    await this.activity.log(trx, { subject: `sandbox://${row.id}`, action: "sandbox_created", summary: `${this.scope.who} created sandbox definition ${name} (version 1)` });
    return row;
  }

  /**
   * The definition locked and read again, so two edits run one after another and each counts its own
   * version; CONFLICT when `expected` is given and it is at another version.
   */
  private async locked(trx: Db, found: SandboxDefinitionsTable, expected: number | undefined): Promise<SandboxDefinitionsTable> {
    const before = (await this.rows.lock(trx, found.id)) ? await this.rows.byId(trx, found.id) : undefined;
    if (!before) throw new ScaffoldError("NOT_FOUND", `Sandbox definition "${found.name}" not found.`, LIST_SANDBOXES_HINT);
    if (expected !== undefined && expected !== before.version) {
      throw new ScaffoldError(
        "CONFLICT",
        `Sandbox definition "${before.name}" is at version ${before.version}, not ${expected}.`,
        `Read it again (GET /api/sandboxes/${before.name}), apply your change to version ${before.version} and send that as expected_version.`,
      );
    }
    return before;
  }

  /**
   * Writes the fields of `target` that differ from `before` (a field left undefined is kept), moving
   * the version up by one and logging what changed; returns `before` itself, writing nothing, when
   * nothing did. `settings` maps the stored settings to the new ones (undefined keeps them).
   */
  private async edit(trx: Db, before: SandboxDefinitionsTable, target: EditTarget, verb: "edited" | "applied"): Promise<{ row: SandboxDefinitionsTable; changes: Record<string, [unknown, unknown]> }> {
    const set: Partial<SandboxDefinitionsTable> = {};
    const changes: Record<string, [unknown, unknown]> = {};
    if (target.description !== undefined && target.description !== before.description) {
      set.description = target.description;
      changes.description = [before.description, target.description];
    }
    if (target.image !== undefined && target.image !== before.image) {
      set.image = target.image;
      changes.image = [before.image, target.image];
    }
    if (target.spaces !== undefined) {
      const was = jsonList(before.space_ids);
      const now = await this.spaceIds(trx, target.spaces);
      if (!same(was, now)) {
        set.space_ids = JSON.stringify(now);
        changes.spaces = [await this.spaceKeys(trx, was), await this.spaceKeys(trx, now)];
      }
    }
    for (const field of LISTS) {
      const given = target[field];
      if (given === undefined) continue;
      const next = SETS.has(field) ? dedupe(field === "allowlist" ? given.map(lower) : given) : [...given];
      const was = jsonList(before[field]);
      if (!same(was, next)) {
        set[field] = JSON.stringify(next);
        changes[field] = [was, next];
      }
    }
    const was = jsonSettings(before.settings);
    const next = target.settings?.(was);
    if (next !== undefined && !same(sorted(was), sorted(next))) {
      set.settings = JSON.stringify(next);
      changes.settings = [was, next];
    }
    const fields = Object.keys(changes);
    if (!fields.length) return { row: before, changes };
    const now = this.clock.now();
    const after = { ...before, ...set, version: before.version + 1, updated_by: this.scope.actor.id, updated_at: now };
    if (!(await this.rows.update(trx, before.id, before.version, { ...set, version: after.version, updated_by: after.updated_by, updated_at: now }))) {
      throw new ScaffoldError("CONFLICT", `Sandbox definition "${before.name}" changed while editing it.`, `Read it again (GET /api/sandboxes/${before.name}) and send the edit again.`);
    }
    await this.activity.log(trx, {
      subject: `sandbox://${before.id}`,
      action: "sandbox_updated",
      summary: `${this.scope.who} ${verb} sandbox definition ${before.name} (version ${before.version} -> ${after.version}: ${fields.join(", ")})`,
      changes: { ...changes, version: [before.version, after.version] },
    });
    return { row: after, changes };
  }

  /** Space keys (or ids, or `space://` links) to ids, in order without repeats; NOT_FOUND for one that doesn't exist. */
  private async spaceIds(db: Db, refs: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    for (const ref of refs) out.push((await resolveSpace(this.links, db, ref)).id);
    return dedupe(out);
  }

  /** Space ids to keys, for activity entries (an id that no longer resolves stays as it is). */
  private async spaceKeys(db: Db, ids: readonly string[]): Promise<string[]> {
    if (!ids.length) return [];
    const described = await this.links.describe(ids.map((id) => `space://${id}`), db);
    return ids.map((id) => {
      const d = described.get(`space://${id}`);
      return d?.exists && d.readable ? d.readable.slice("space://".length) : id;
    });
  }
}

/** Settings with their keys in one order, so comparing them ignores the order they were set in. */
const sorted = (s: Partial<SandboxSettings>) => Object.fromEntries(Object.entries(s).sort(([a], [b]) => a.localeCompare(b)));
