import { requireAdmin, ScaffoldError, type ActivityLogger, type ActorScope, type Clock, type IdGenerator, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { resolveSpace } from "../runner-space/space-ref.js";
import { sandboxName } from "./sandbox-name.js";
import { LIST_SANDBOXES_HINT, resolveSandbox } from "./sandbox-ref.js";
import type { SandboxTaskerServices } from "./sandbox-services.port.js";
import type { SandboxSettings } from "./sandbox-settings.js";
import type { SandboxDTO } from "./sandbox.dto.js";
import type { SandboxRepository } from "./sandbox.repository.js";
import type { CreateSandboxInput, UpdateSandboxInput } from "./sandbox.shapes.js";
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

/**
 * Sandbox definitions (docs/suite/runner.md §2, decisions.md D82): what a sandbox is made from, its
 * repos, image, setup, firewall allowlist, the names of the secrets it needs and its runner settings.
 * Admins create and edit them (`requireAdmin`), over HTTP and the CLI, not MCP; anyone signed in reads
 * them, since a runner reads its settings with its own (member's) token. Every edit that changes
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
    requireAdmin(this.scope, "Creating a sandbox definition", "scaffold-admin sandbox create --file <definition>.json");
    const name = sandboxName(input.name);
    const now = this.clock.now();
    const me = this.scope.actor.id;
    const row = await this.db.transaction().execute(async (trx) => {
      const spaceIds = await this.spaceIds(trx, input.spaces ?? []);
      const row: SandboxDefinitionsTable = {
        id: this.ids.newId("sbx"),
        name,
        version: 1,
        description: input.description ?? null,
        space_ids: JSON.stringify(spaceIds),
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
      if (!(await this.rows.insert(trx, row))) {
        throw new ScaffoldError("CONFLICT", `Sandbox definition "${name}" already exists.`, `Edit it instead (PATCH /api/sandboxes/${name}, or scaffold-admin sandbox update ${name} --file <changes>.json), or choose another name.`);
      }
      await this.activity.log(trx, { subject: `sandbox://${row.id}`, action: "sandbox_created", summary: `${this.scope.who} created sandbox definition ${name} (version 1)` });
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
    requireAdmin(this.scope, "Editing a sandbox definition", `scaffold-admin sandbox update ${sandbox} --file <changes>.json`);
    const now = this.clock.now();
    const row = await this.db.transaction().execute(async (trx) => {
      const found = await resolveSandbox(this.rows, trx, sandbox);
      // Locked and read again, so two edits run one after another and each counts its own version.
      const before = (await this.rows.lock(trx, found.id)) ? await this.rows.byId(trx, found.id) : undefined;
      if (!before) throw new ScaffoldError("NOT_FOUND", `Sandbox definition "${found.name}" not found.`, LIST_SANDBOXES_HINT);
      if (input.expected_version !== undefined && input.expected_version !== before.version) {
        throw new ScaffoldError(
          "CONFLICT",
          `Sandbox definition "${before.name}" is at version ${before.version}, not ${input.expected_version}.`,
          `Read it again (GET /api/sandboxes/${before.name}), apply your change to version ${before.version} and send that as expected_version.`,
        );
      }
      const set: Partial<SandboxDefinitionsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.description !== undefined && input.description !== before.description) {
        set.description = input.description;
        changes.description = [before.description, input.description];
      }
      if (input.image !== undefined && input.image !== before.image) {
        set.image = input.image;
        changes.image = [before.image, input.image];
      }
      if (input.spaces !== undefined) {
        const was = jsonList(before.space_ids);
        const now = await this.spaceIds(trx, input.spaces);
        if (!same(was, now)) {
          set.space_ids = JSON.stringify(now);
          changes.spaces = [await this.spaceKeys(trx, was), await this.spaceKeys(trx, now)];
        }
      }
      for (const field of LISTS) {
        const given = input[field];
        if (given === undefined) continue;
        const next = SETS.has(field) ? dedupe(field === "allowlist" ? given.map(lower) : given) : [...given];
        const was = jsonList(before[field]);
        if (!same(was, next)) {
          set[field] = JSON.stringify(next);
          changes[field] = [was, next];
        }
      }
      if (input.settings !== undefined) {
        const was = jsonSettings(before.settings);
        const next: Partial<SandboxSettings> = { ...was };
        for (const [k, v] of Object.entries(input.settings) as [keyof SandboxSettings, unknown][]) {
          if (v === null) delete next[k];
          else if (v !== undefined) (next as Record<string, unknown>)[k] = v;
        }
        if (!same(sorted(was), sorted(next))) {
          set.settings = JSON.stringify(next);
          changes.settings = [was, next];
        }
      }
      const fields = Object.keys(changes);
      if (!fields.length) return before;
      const after = { ...before, ...set, version: before.version + 1, updated_by: this.scope.actor.id, updated_at: now };
      if (!(await this.rows.update(trx, before.id, before.version, { ...set, version: after.version, updated_by: after.updated_by, updated_at: now }))) {
        throw new ScaffoldError("CONFLICT", `Sandbox definition "${before.name}" changed while editing it.`, `Read it again (GET /api/sandboxes/${before.name}) and send the edit again.`);
      }
      await this.activity.log(trx, {
        subject: `sandbox://${before.id}`,
        action: "sandbox_updated",
        summary: `${this.scope.who} edited sandbox definition ${before.name} (version ${before.version} -> ${after.version}: ${fields.join(", ")})`,
        changes: { ...changes, version: [before.version, after.version] },
      });
      return after;
    });
    return this.view.one(tasker, row);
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
