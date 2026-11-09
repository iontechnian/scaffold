import { createHash, randomBytes } from "node:crypto";
import { sql, type Kysely } from "kysely";
import { createDatabase, describeDatabase, resolveDatabaseUrl } from "./db/connection.js";
import { migrateToLatest } from "./db/migrate.js";
import type { DB } from "./db/schema.js";
import type { ChecklistItemsTable } from "./entities/checklist/checklist.table.js";
import type { CustomFieldsTable } from "./entities/custom-field/custom-field.table.js";
import type { ListsTable } from "./entities/list/list.table.js";
import type { SpacesTable } from "./entities/space/space.table.js";
import type { StatusesTable } from "./entities/status/status.table.js";
import type { TasksTable } from "./entities/task/task.table.js";
import type { SavedViewsTable } from "./entities/view/view.table.js";
import { invalid, notFound, TaskerError } from "./shared/errors.js";
import { newId } from "./shared/ids.js";
import { INSTANCE_SCOPE } from "./shared/instance-scope.js";
import { BUILTIN_PLAYBOOKS, PLAYBOOK_NAMES, type PlaybookName } from "./entities/playbook/builtin-playbooks.js";
import {
  type PlaybookDTO,
  CLOSED_CATEGORIES,
  DEFAULT_STATUSES,
  STATUS_CATEGORIES,
  intToPriority,
  priorityToInt,
  type ActivityDTO,
  type Actor,
  type ActorDTO,
  type RegisterAgentInput,
  type AccessTokenDTO,
  type CreateTokenInput,
  type ActorKind,
  type AddCommentInput,
  type ClaimTaskInput,
  type CommentDTO,
  type CommentKind,
  type CreateListInput,
  type CreateSpaceInput,
  type CreateTasksInput,
  type GetActivityInput,
  type GetTaskInput,
  type ListDTO,
  type NewTaskInput,
  type QueryTasksInput,
  type ReleaseTaskInput,
  type SetDependencyInput,
  type SpaceDTO,
  type StatusCategory,
  type StatusDTO,
  type TaskDetail,
  type TaskLink,
  type TaskSummary,
  type UpdateTaskInput,
  viewFilters,
  type CreateViewInput,
  type DeleteViewInput,
  type ListViewsInput,
  type QueryViewInput,
  type UpdateViewInput,
  type ViewDTO,
  type ViewFilters,
  type ChecklistItemDTO,
  type ChecklistProgress,
  type EditChecklistInput,
  type CreateFieldInput,
  type FieldDTO,
  type FieldType,
  type FieldValue,
  type ListFieldsInput,
  type UpdateFieldInput,
  type UpdateSpaceInput,
  type CreateStatusInput,
  type UpdateStatusInput,
  type ReorderStatusesInput,
  type DeleteStatusInput,
} from "./entities/index.js";

type Db = Kysely<DB>;
type TaskRow = TasksTable & {
  space_key: string;
  list_name: string;
  status_name: string;
  status_category: string;
  parent_number: number | null;
};

const now = () => new Date().toISOString();
/** Categories a space must always keep one status in (TASKER-5). */
const REQUIRED_CATEGORIES: readonly StatusCategory[] = ["todo", "in_progress", "done"];
const isClosed = (category: string) => (CLOSED_CATEGORIES as readonly string[]).includes(category);
const refOf = (row: { space_key: string; number: number }) => `${row.space_key}-${row.number}`;
const normalizeTag = (t: string) => t.trim().toLowerCase().replace(/\s+/g, "-");

function chunk<T>(items: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function normalizeActorId(raw: string): string {
  const id = raw.trim().toLowerCase().replace(/\s+/g, "-");
  if (!/^[a-z0-9][a-z0-9._@-]{0,63}$/.test(id)) {
    throw invalid(`Invalid actor id "${raw}".`, "Actor ids are short handles like \"elly\" or \"claude-code\" (letters, digits, . _ - @).");
  }
  return id;
}

function normalizeDate(value: string | null | undefined, field: string): string | null | undefined {
  if (value === undefined || value === null) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw invalid(`Invalid date for ${field}: "${value}".`, 'Use ISO-8601, e.g. "2026-11-20" or "2026-11-20T17:00:00Z".');
  }
  return d.toISOString();
}

function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function activeLease(row: Pick<TasksTable, "lease_owner" | "lease_expires_at">, at = now()) {
  if (!row.lease_owner || !row.lease_expires_at || row.lease_expires_at <= at) return null;
  return { owner: row.lease_owner, expires_at: row.lease_expires_at };
}

export interface OpenOptions {
  /** e.g. "sqlite:~/.scaffold/tasker/tasker.db" or "postgres://..."; defaults to TASKER_DATABASE_URL. */
  databaseUrl?: string;
  actor: { id: string; kind?: ActorKind; display_name?: string | null };
  /** Record `actor` in the actors table (default true). The HTTP server's base handle in token mode skips this. */
  register?: boolean;
}

/**
 * The single entry point for all task-manager behaviour. Every interface (MCP, HTTP, tests)
 * goes through this class so rules such as activity logging, status semantics and leases
 * are enforced in one place. A service instance is bound to the actor making the calls.
 */
export class TaskerService {
  private constructor(
    readonly db: Db,
    readonly actor: Actor,
    readonly location: string,
    /** Set when acting as a persona: the identity of the underlying connection. */
    readonly via: string | null = null,
  ) {}

  /** Label used in human-readable activity summaries. */
  get who(): string {
    return this.actor.display_name || this.actor.id;
  }

  static async open(opts: OpenOptions): Promise<TaskerService> {
    const config = resolveDatabaseUrl(opts.databaseUrl);
    const db = await createDatabase(config);
    await migrateToLatest(db);
    const svc = new TaskerService(db, toActor(opts.actor), describeDatabase(config));
    if (opts.register !== false) await svc.registerSelf();
    return svc;
  }

  /** Same database, different acting identity (e.g. per HTTP request). */
  async as(actor: OpenOptions["actor"]): Promise<TaskerService> {
    const svc = new TaskerService(this.db, toActor(actor), this.location);
    await svc.registerSelf();
    return svc;
  }

  /**
   * Act as a registered agent persona (e.g. "reviewer") for subsequent calls, while recording this
   * service's identity as `via`. Only agents can be impersonated: never humans, so an agent can't
   * post as the user. Passing undefined, or this service's own id, returns this service unchanged.
   */
  async actingAs(personaId: string | undefined | null): Promise<TaskerService> {
    if (!personaId?.trim()) return this;
    const id = normalizeActorId(personaId);
    if (id === this.actor.id) return this;
    const row = await this.db.selectFrom("actors").selectAll().where("id", "=", id).executeTakeFirst();
    if (!row || row.kind !== "agent") {
      const agents = (await this.db.selectFrom("actors").select("id").where("kind", "=", "agent").orderBy("id").execute()).map((a) => a.id);
      throw new TaskerError(
        row ? "VALIDATION" : "NOT_FOUND",
        row ? `"${id}" is a ${row.kind}, not an agent; only agent personas can be acted as.` : `No agent persona "${id}".`,
        `Register it first with register_agent. Known agents: ${agents.join(", ") || "none"}.`,
      );
    }
    await this.db.updateTable("actors").set({ last_seen_at: now() }).where("id", "=", id).execute();
    return new TaskerService(this.db, { id, kind: "agent", display_name: row.display_name }, this.location, this.via ?? this.actor.id);
  }

  /** Create or update an agent persona. Idempotent; refuses to turn a human into an agent. */
  async registerAgent(input: RegisterAgentInput): Promise<ActorDTO> {
    const id = normalizeActorId(input.id);
    const existing = await this.db.selectFrom("actors").selectAll().where("id", "=", id).executeTakeFirst();
    if (existing && existing.kind !== "agent" && existing.last_seen_at !== null) {
      throw new TaskerError("CONFLICT", `"${id}" is already a ${existing.kind}.`, "Choose a different id for the agent.");
    }
    const ts = now();
    if (existing) {
      await this.db
        .updateTable("actors")
        .set({ kind: "agent", display_name: input.display_name.trim(), description: input.description ?? existing.description })
        .where("id", "=", id)
        .execute();
    } else {
      await this.db
        .insertInto("actors")
        .values({ id, kind: "agent", display_name: input.display_name.trim(), description: input.description ?? null, created_at: ts, last_seen_at: null })
        .execute();
    }
    await this.log(this.db, { action: existing ? "agent_updated" : "agent_registered", summary: `${this.who} ${existing ? "updated" : "registered"} agent ${input.display_name.trim()} (${id})` });
    return (await this.listActors()).find((a) => a.id === id)!;
  }

  // -------------------------------------------------------------------------
  // Access tokens (network deployments). Admin operations: callers must be trusted
  // (the admin CLI runs inside the container); they are not exposed over HTTP or MCP.
  // -------------------------------------------------------------------------

  /** Issue a bearer token that authenticates as `actor`. The secret is returned once; only its hash is stored. */
  async createToken(input: CreateTokenInput): Promise<AccessTokenDTO & { token: string }> {
    const actorId = normalizeActorId(input.actor);
    const kind = input.kind ?? "human";
    const secret = `scf_${randomBytes(32).toString("base64url")}`;
    const id = newId("tok");
    const ts = now();
    await this.db.transaction().execute(async (trx) => {
      const existing = await trx.selectFrom("actors").selectAll().where("id", "=", actorId).executeTakeFirst();
      if (existing && existing.kind !== kind && existing.last_seen_at !== null) {
        throw new TaskerError(
          "CONFLICT",
          `"${actorId}" already exists as a ${existing.kind}.`,
          `Pass kind "${existing.kind}" to issue a token for it, or choose another id.`,
        );
      }
      if (existing) {
        await trx
          .updateTable("actors")
          .set({ kind, display_name: input.display_name ?? existing.display_name })
          .where("id", "=", actorId)
          .execute();
      } else {
        await trx
          .insertInto("actors")
          .values({ id: actorId, kind, display_name: input.display_name ?? null, description: null, created_at: ts, last_seen_at: null })
          .execute();
      }
      await trx
        .insertInto("api_tokens")
        .values({ id, actor_id: actorId, label: input.label ?? null, token_hash: hashToken(secret), created_at: ts, last_used_at: null, revoked_at: null })
        .execute();
      await this.log(trx, { action: "token_created", summary: `${this.who} issued an access token for ${input.display_name || actorId}${input.label ? ` (${input.label})` : ""}` });
    });
    return { id, actor: actorId, actor_kind: kind, label: input.label ?? null, created_at: ts, last_used_at: null, revoked_at: null, token: secret };
  }

  async listTokens(opts: { includeRevoked?: boolean } = {}): Promise<AccessTokenDTO[]> {
    let q = this.db
      .selectFrom("api_tokens as t")
      .innerJoin("actors as a", "a.id", "t.actor_id")
      .select(["t.id", "t.actor_id", "a.kind", "t.label", "t.created_at", "t.last_used_at", "t.revoked_at"])
      .orderBy("t.created_at");
    if (!opts.includeRevoked) q = q.where("t.revoked_at", "is", null);
    const rows = await q.execute();
    return rows.map((r) => ({ id: r.id, actor: r.actor_id, actor_kind: r.kind as ActorKind, label: r.label, created_at: r.created_at, last_used_at: r.last_used_at, revoked_at: r.revoked_at }));
  }

  /** Revoke one token by id, or every token of an actor. Returns how many were revoked. */
  async revokeTokens(target: { id?: string; actor?: string }): Promise<number> {
    if (!target.id && !target.actor) throw invalid("Nothing to revoke.", "Pass a token id (tok_...) or an actor id.");
    let q = this.db.updateTable("api_tokens").set({ revoked_at: now() }).where("revoked_at", "is", null);
    if (target.id) q = q.where("id", "=", target.id);
    if (target.actor) q = q.where("actor_id", "=", normalizeActorId(target.actor));
    const res = await q.executeTakeFirst();
    const n = Number(res.numUpdatedRows);
    if (n === 0) throw notFound(`Active token matching ${target.id ?? target.actor}`, "List tokens to see valid ids.");
    await this.log(this.db, { action: "token_revoked", summary: `${this.who} revoked ${n} access token${n === 1 ? "" : "s"} (${target.id ?? target.actor})` });
    return n;
  }

  /** Resolve a bearer token to a service acting as its actor, or null if unknown/revoked. */
  async authenticate(secret: string): Promise<TaskerService | null> {
    if (!secret.startsWith("scf_")) return null;
    const row = await this.db
      .selectFrom("api_tokens as t")
      .innerJoin("actors as a", "a.id", "t.actor_id")
      .select(["t.id", "t.last_used_at", "a.id as actor_id", "a.kind", "a.display_name", "a.last_seen_at"])
      .where("t.token_hash", "=", hashToken(secret))
      .where("t.revoked_at", "is", null)
      .executeTakeFirst();
    if (!row) return null;
    // Record usage at most once a minute so polling clients don't write on every request.
    const ts = now();
    const stale = (v: string | null) => !v || Date.parse(ts) - Date.parse(v) > 60_000;
    if (stale(row.last_used_at)) await this.db.updateTable("api_tokens").set({ last_used_at: ts }).where("id", "=", row.id).execute();
    if (stale(row.last_seen_at)) await this.db.updateTable("actors").set({ last_seen_at: ts }).where("id", "=", row.actor_id).execute();
    return new TaskerService(this.db, { id: row.actor_id, kind: row.kind as ActorKind, display_name: row.display_name }, this.location);
  }

  async countTokens(): Promise<number> {
    const r = await this.db.selectFrom("api_tokens").select((eb) => eb.fn.countAll().as("n")).where("revoked_at", "is", null).executeTakeFirstOrThrow();
    return Number(r.n);
  }

  // -------------------------------------------------------------------------
  // Playbooks: user-editable process text for MCP prompts. Reads are open to everyone;
  // writes reach other users' agents, so only trusted callers (tasker-admin) use them for now.
  // -------------------------------------------------------------------------

  /** Resolve a playbook for a space (space override, then instance override, then built-in). */
  async getPlaybook(name: string, space?: string | null): Promise<PlaybookDTO> {
    const pb = playbookName(name);
    const sp = space ? await this.resolveSpace(this.db, space) : null;
    const rows = await this.db
      .selectFrom("playbooks")
      .selectAll()
      .where("name", "=", pb)
      .where("scope", "in", sp ? [sp.id, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    const row = (sp && rows.find((r) => r.scope === sp.id)) || rows.find((r) => r.scope === INSTANCE_SCOPE);
    const base = { name: pb, title: BUILTIN_PLAYBOOKS[pb].title };
    if (!row) return { ...base, space: null, source: "builtin", body: BUILTIN_PLAYBOOKS[pb].body, updated_by: null, updated_at: null };
    const isSpace = row.scope !== INSTANCE_SCOPE;
    return { ...base, space: isSpace ? sp!.key : null, source: isSpace ? "space" : "instance", body: row.body, updated_by: row.updated_by, updated_at: row.updated_at };
  }

  /** Every override that exists, plus the built-in names, for admin listings. */
  async listPlaybooks(): Promise<{ builtin: { name: string; title: string; description: string }[]; overrides: (PlaybookDTO & { scope: string })[] }> {
    const rows = await this.db
      .selectFrom("playbooks as p")
      .leftJoin("spaces as s", "s.id", "p.scope")
      .select(["p.name", "p.scope", "p.body", "p.updated_by", "p.updated_at", "s.key"])
      .orderBy("p.name")
      .orderBy("p.scope")
      .execute();
    return {
      builtin: PLAYBOOK_NAMES.map((n) => ({ name: n, title: BUILTIN_PLAYBOOKS[n].title, description: BUILTIN_PLAYBOOKS[n].description })),
      overrides: rows.map((r) => {
        const pb = r.name as PlaybookName;
        const isSpace = r.scope !== INSTANCE_SCOPE;
        return {
          name: pb,
          title: BUILTIN_PLAYBOOKS[pb]?.title ?? pb,
          scope: isSpace ? (r.key ?? r.scope) : "instance",
          space: isSpace ? (r.key ?? null) : null,
          source: isSpace ? "space" : "instance",
          body: r.body,
          updated_by: r.updated_by,
          updated_at: r.updated_at,
        };
      }),
    };
  }

  /** Override a playbook instance-wide or for one space. The previous text is kept in the activity log. */
  async setPlaybook(input: { name: string; space?: string | null; body: string }): Promise<PlaybookDTO> {
    const pb = playbookName(input.name);
    const body = input.body.trim();
    if (!body) throw invalid("Playbook body is empty.", "To go back to the default, reset the playbook instead.");
    if (body.length > 20_000) throw invalid("Playbook body is too long (max 20000 characters).", "Keep process text short; agents read it on every prompt.");
    const sp = input.space ? await this.resolveSpace(this.db, input.space) : null;
    const scope = sp?.id ?? INSTANCE_SCOPE;
    await this.db.transaction().execute(async (trx) => {
      const before = await this.effectivePlaybookBody(trx, pb, sp?.id);
      const existing = await trx.selectFrom("playbooks").select("id").where("name", "=", pb).where("scope", "=", scope).executeTakeFirst();
      if (existing) {
        await trx.updateTable("playbooks").set({ body, updated_by: this.actor.id, updated_at: now() }).where("id", "=", existing.id).execute();
      } else {
        await trx.insertInto("playbooks").values({ id: newId("pbk"), name: pb, scope, body, updated_by: this.actor.id, updated_at: now() }).execute();
      }
      await this.log(trx, {
        space_id: sp?.id,
        action: "playbook_updated",
        summary: `${this.who} updated the ${pb} playbook for ${sp ? sp.key : "the whole instance"}`,
        changes: { body: [before, body] },
      });
    });
    return this.getPlaybook(pb, sp?.key);
  }

  /** Remove an override so the next level (instance, then built-in) applies again. */
  async resetPlaybook(input: { name: string; space?: string | null }): Promise<PlaybookDTO> {
    const pb = playbookName(input.name);
    const sp = input.space ? await this.resolveSpace(this.db, input.space) : null;
    const scope = sp?.id ?? INSTANCE_SCOPE;
    await this.db.transaction().execute(async (trx) => {
      const before = await this.effectivePlaybookBody(trx, pb, sp?.id);
      const res = await trx.deleteFrom("playbooks").where("name", "=", pb).where("scope", "=", scope).executeTakeFirst();
      if (Number(res.numDeletedRows) === 0) {
        throw notFound(`A ${pb} playbook override for ${sp ? sp.key : "the instance"}`, "Nothing to reset; list playbooks to see existing overrides.");
      }
      const after = await this.effectivePlaybookBody(trx, pb, sp?.id);
      await this.log(trx, {
        space_id: sp?.id,
        action: "playbook_reset",
        summary: `${this.who} reset the ${pb} playbook for ${sp ? sp.key : "the whole instance"} to the ${sp ? "instance/built-in" : "built-in"} default`,
        changes: { body: [before, after] },
      });
    });
    return this.getPlaybook(pb, sp?.key);
  }

  private async effectivePlaybookBody(db: Db, name: PlaybookName, spaceId?: string): Promise<string> {
    const rows = await db
      .selectFrom("playbooks")
      .select(["scope", "body"])
      .where("name", "=", name)
      .where("scope", "in", spaceId ? [spaceId, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    return ((spaceId && rows.find((r) => r.scope === spaceId)) || rows.find((r) => r.scope === INSTANCE_SCOPE))?.body ?? BUILTIN_PLAYBOOKS[name].body;
  }

  async listActors(): Promise<ActorDTO[]> {
    const rows = await this.db.selectFrom("actors").select(["id", "kind", "display_name", "description", "last_seen_at"]).orderBy("id").execute();
    return rows.map((r) => ({ ...r, kind: r.kind as ActorKind }));
  }

  async close(): Promise<void> {
    await this.db.destroy();
  }

  private async registerSelf() {
    const existing = await this.db.selectFrom("actors").selectAll().where("id", "=", this.actor.id).executeTakeFirst();
    if (!existing) {
      await this.db
        .insertInto("actors")
        .values({
          id: this.actor.id,
          kind: this.actor.kind,
          display_name: this.actor.display_name ?? null,
          description: null,
          created_at: now(),
          last_seen_at: now(),
        })
        .execute();
    } else {
      await this.db
        .updateTable("actors")
        .set({
          kind: this.actor.kind,
          display_name: this.actor.display_name ?? existing.display_name,
          last_seen_at: now(),
        })
        .where("id", "=", this.actor.id)
        .execute();
    }
  }

  // -------------------------------------------------------------------------
  // Overview
  // -------------------------------------------------------------------------

  async getOverview() {
    const spaces = await this.listSpaces();
    const counts = await this.db
      .selectFrom("tasks as t")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .select(["t.space_id", "st.category", (eb) => eb.fn.countAll().as("n")])
      .where("t.archived_at", "is", null)
      .groupBy(["t.space_id", "st.category"])
      .execute();
    const actors = await this.listActors();
    const mine = await this.queryTasks({ assignee: "me", limit: 25 });
    const ready = await this.queryTasks({ ready_only: true, limit: 1 });
    const custom = await this.customPlaybooksByScope();

    return {
      you: { ...this.actor, via: this.via ?? undefined },
      database: this.location,
      // Customised team conventions (playbooks). Instance-wide here; per-space ones on each space,
      // which take precedence. Absent means the built-in defaults apply.
      ...(custom.has(INSTANCE_SCOPE) ? { process: custom.get(INSTANCE_SCOPE) } : {}),
      spaces: spaces.map((s) => {
        const byCategory: Partial<Record<StatusCategory, number>> = {};
        for (const c of counts.filter((c) => c.space_id === s.id)) {
          byCategory[c.category as StatusCategory] = Number(c.n);
        }
        return { ...s, task_counts: byCategory, ...(custom.has(s.id) ? { process: custom.get(s.id) } : {}) };
      }),
      actors,
      your_open_tasks: mine.tasks,
      ready_tasks_available: ready.total,
      status_categories: STATUS_CATEGORIES,
    };
  }

  // -------------------------------------------------------------------------
  // Spaces & lists
  // -------------------------------------------------------------------------

  async listSpaces(opts: { include_archived?: boolean } = {}): Promise<SpaceDTO[]> {
    let q = this.db.selectFrom("spaces").selectAll();
    if (!opts.include_archived) q = q.where("archived_at", "is", null);
    const spaces = await q.orderBy("key").execute();
    return Promise.all(spaces.map((s) => this.spaceDto(this.db, s)));
  }

  async getSpace(ref: string): Promise<SpaceDTO> {
    return this.spaceDto(this.db, await this.resolveSpace(this.db, ref));
  }

  async createSpace(input: CreateSpaceInput): Promise<SpaceDTO> {
    const statuses = input.statuses ?? DEFAULT_STATUSES;
    const names = new Set<string>();
    for (const s of statuses) {
      const k = s.name.trim().toLowerCase();
      if (names.has(k)) throw invalid(`Duplicate status name "${s.name}".`);
      names.add(k);
    }
    if (statuses.every((s) => isClosed(s.category))) {
      throw invalid("A space needs at least one open (non done/cancelled) status.");
    }

    const space = await this.db.transaction().execute(async (trx) => {
      const key = input.key ? input.key.toUpperCase() : await this.deriveKey(trx, input.name);
      const clash = await trx.selectFrom("spaces").select("id").where("key", "=", key).executeTakeFirst();
      if (clash) throw new TaskerError("CONFLICT", `Space key "${key}" is already used.`, "Pick another `key`.");

      const ts = now();
      const row: SpacesTable = {
        id: newId("spc"),
        key,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        next_task_number: 1,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
      };
      await trx.insertInto("spaces").values(row).execute();
      await trx
        .insertInto("statuses")
        .values(
          statuses.map((s, i) => ({
            id: newId("sts"),
            space_id: row.id,
            name: s.name.trim(),
            category: s.category,
            color: s.color ?? DEFAULT_STATUSES.find((d) => d.category === s.category)?.color ?? null,
            position: i,
            description: ("description" in s && s.description?.trim()) || null,
          })),
        )
        .execute();
      const lists = input.lists?.length ? input.lists : ["General"];
      for (const [i, name] of lists.entries()) {
        await trx
          .insertInto("lists")
          .values({ id: newId("lst"), space_id: row.id, name: name.trim(), description: null, position: i, created_at: ts, updated_at: ts, archived_at: null })
          .execute();
      }
      await this.log(trx, { space_id: row.id, action: "space_created", summary: `${this.who} created space ${key} (${row.name})` });
      return row;
    });
    return this.getSpace(space.id);
  }

  async createList(input: CreateListInput): Promise<ListDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const dup = await trx
        .selectFrom("lists")
        .select("id")
        .where("space_id", "=", space.id)
        .where((eb) => eb(eb.fn("lower", ["name"]), "=", input.name.trim().toLowerCase()))
        .executeTakeFirst();
      if (dup) throw new TaskerError("CONFLICT", `List "${input.name}" already exists in ${space.key}.`, `Its id is ${dup.id}.`);
      const max = await trx.selectFrom("lists").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
      const ts = now();
      const id = newId("lst");
      await trx
        .insertInto("lists")
        .values({ id, space_id: space.id, name: input.name.trim(), description: input.description ?? null, position: Number(max?.p ?? -1) + 1, created_at: ts, updated_at: ts, archived_at: null })
        .execute();
      await this.log(trx, { space_id: space.id, action: "list_created", summary: `${this.who} created list "${input.name}" in ${space.key}` });
      return id;
    });
    const row = await this.db
      .selectFrom("lists as l")
      .innerJoin("spaces as s", "s.id", "l.space_id")
      .select(["l.id", "l.name", "l.description", "s.key"])
      .where("l.id", "=", id)
      .executeTakeFirstOrThrow();
    return { id: row.id, space: row.key, name: row.name, description: row.description, open_tasks: 0 };
  }

  // -------------------------------------------------------------------------
  // Space settings (TASKER-5): edit a space and its workflow statuses.
  // Invariants: status names are unique per space (case-insensitive), and a space never loses
  // its last todo, in_progress or done status, so category shortcuts ("done") keep resolving.
  // -------------------------------------------------------------------------

  async updateSpace(input: UpdateSpaceInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const patch: Partial<SpacesTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.name !== undefined && input.name.trim() !== space.name) {
        if (!input.name.trim()) throw invalid("Space name can't be empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        patch.name = input.name.trim();
        changes.name = [space.name, patch.name];
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== space.description) {
          patch.description = desc;
          changes.description = [space.description, desc];
        }
      }
      if (input.archived !== undefined && input.archived !== (space.archived_at !== null)) {
        patch.archived_at = input.archived ? now() : null;
        changes.archived = [space.archived_at !== null, input.archived];
      }
      if (!Object.keys(changes).length) return space.id;
      await trx.updateTable("spaces").set({ ...patch, updated_at: now() }).where("id", "=", space.id).execute();
      const what =
        changes.archived && Object.keys(changes).length === 1
          ? `${input.archived ? "archived" : "unarchived"} space ${space.key}`
          : `updated space ${space.key}: ${describeChanges(changes)}`;
      await this.log(trx, {
        space_id: space.id,
        action: changes.archived ? (input.archived ? "space_archived" : "space_unarchived") : "space_updated",
        summary: `${this.who} ${what}`,
        changes,
      });
      return space.id;
    });
    return this.getSpace(id);
  }

  async createStatus(input: CreateStatusInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const statuses = await this.statusesFor(trx, space.id);
      const name = this.checkStatusName(statuses, input.name, space.key);
      const row: StatusesTable = {
        id: newId("sts"),
        space_id: space.id,
        name,
        category: input.category,
        color: input.color ?? DEFAULT_STATUSES.find((d) => d.category === input.category)?.color ?? null,
        position: statuses.length,
        description: input.description?.trim() || null,
      };
      await trx.insertInto("statuses").values(row).execute();
      const order = statuses.map((s) => s.id);
      order.splice(Math.min(input.position ?? order.length, order.length), 0, row.id);
      await this.renumberStatuses(trx, order);
      await this.log(trx, {
        space_id: space.id,
        action: "status_created",
        summary: `${this.who} added status "${name}" (${input.category}) to ${space.key}`,
      });
      return space.id;
    });
    return this.getSpace(id);
  }

  async updateStatus(input: UpdateStatusInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const statuses = await this.statusesFor(trx, space.id);
      const status = this.findStatus(statuses, input.status, space.key);
      const patch: Partial<StatusesTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.name !== undefined && input.name.trim() !== status.name) {
        patch.name = this.checkStatusName(statuses, input.name, space.key, status.id);
        changes.name = [status.name, patch.name];
      }
      if (input.color !== undefined && input.color !== status.color) {
        patch.color = input.color;
        changes.color = [status.color, input.color];
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== status.description) {
          patch.description = desc;
          changes.description = [status.description, desc];
        }
      }
      let recategorised = 0;
      if (input.category !== undefined && input.category !== status.category) {
        const next = input.category;
        this.checkRequiredCategories(space.key, statuses, statuses.map((s) => (s.id === status.id ? { category: next } : s)));
        patch.category = next;
        changes.category = [status.category, next];
        recategorised = await this.syncCompletion(trx, status.id, isClosed(status.category), isClosed(next));
      }
      if (Object.keys(patch).length) await trx.updateTable("statuses").set(patch).where("id", "=", status.id).execute();
      const from = statuses.indexOf(status);
      if (input.position !== undefined && input.position !== from) {
        const order = statuses.map((s) => s.id).filter((s) => s !== status.id);
        order.splice(Math.min(input.position, order.length), 0, status.id);
        await this.renumberStatuses(trx, order);
        if (order.indexOf(status.id) !== from) changes.position = [from, order.indexOf(status.id)];
      }
      if (!Object.keys(changes).length) return space.id;
      await this.log(trx, {
        space_id: space.id,
        action: "status_updated",
        summary:
          `${this.who} updated status "${status.name}" in ${space.key}: ${describeChanges(changes)}` +
          (recategorised ? ` (completion date updated on ${recategorised} task${recategorised === 1 ? "" : "s"})` : ""),
        changes,
      });
      return space.id;
    });
    return this.getSpace(id);
  }

  async reorderStatuses(input: ReorderStatusesInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const statuses = await this.statusesFor(trx, space.id);
      const order = input.order.map((ref) => this.findStatus(statuses, ref, space.key));
      const ids = new Set(order.map((s) => s.id));
      if (ids.size !== order.length || ids.size !== statuses.length) {
        throw invalid(
          `\`order\` must list each of the ${statuses.length} statuses of ${space.key} exactly once.`,
          `Current order: ${statuses.map((s) => `"${s.name}"`).join(", ")}.`,
        );
      }
      const before = statuses.map((s) => s.name);
      const after = order.map((s) => s.name);
      if (before.every((n, i) => n === after[i])) return space.id;
      await this.renumberStatuses(
        trx,
        order.map((s) => s.id),
      );
      await this.log(trx, {
        space_id: space.id,
        action: "statuses_reordered",
        summary: `${this.who} reordered the statuses of ${space.key}: ${after.join(" → ")}`,
        changes: { order: [before, after] },
      });
      return space.id;
    });
    return this.getSpace(id);
  }

  /** Delete a status. If tasks use it (archived ones included), `move_to` is required and they move there first. */
  async deleteStatus(input: DeleteStatusInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const statuses = await this.statusesFor(trx, space.id);
      const status = this.findStatus(statuses, input.status, space.key);
      const others = statuses.filter((s) => s.id !== status.id);
      this.checkRequiredCategories(space.key, statuses, others);
      const used = await trx
        .selectFrom("tasks")
        .select(["id", "number", "version", "completed_at"])
        .where("status_id", "=", status.id)
        .orderBy("number")
        .execute();
      let target: StatusesTable | null = null;
      if (used.length) {
        if (!input.move_to) {
          throw invalid(
            `${used.length} task${used.length === 1 ? " uses" : "s use"} status "${status.name}" in ${space.key}.`,
            `Pass \`move_to\` with the status to move them to: ${others.map((s) => `"${s.name}"`).join(", ")}.`,
            { tasks_using_status: used.length },
          );
        }
        const dest = this.findStatus(others, input.move_to, space.key);
        target = dest;
        const closing = isClosed(dest.category) && !isClosed(status.category);
        const reopening = !isClosed(dest.category) && isClosed(status.category);
        const ts = now();
        for (const t of used) {
          await trx
            .updateTable("tasks")
            .set({
              status_id: dest.id,
              updated_at: ts,
              version: t.version + 1,
              ...(closing ? { completed_at: t.completed_at ?? ts, lease_owner: null, lease_expires_at: null } : {}),
              ...(reopening ? { completed_at: null } : {}),
            })
            .where("id", "=", t.id)
            .execute();
          await this.log(trx, {
            task_id: t.id,
            space_id: space.id,
            action: "status_changed",
            summary: `${this.who} moved ${space.key}-${t.number} from "${status.name}" to "${dest.name}" (status "${status.name}" was deleted)`,
            changes: { status: [status.name, dest.name] },
          });
        }
      }
      await trx.deleteFrom("statuses").where("id", "=", status.id).execute();
      await this.renumberStatuses(
        trx,
        others.map((s) => s.id),
      );
      await this.log(trx, {
        space_id: space.id,
        action: "status_deleted",
        summary:
          `${this.who} deleted status "${status.name}" from ${space.key}` +
          (target ? ` and moved ${used.length} task${used.length === 1 ? "" : "s"} to "${target.name}"` : ""),
        changes: { status: [status.name, null] },
      });
      return space.id;
    });
    return this.getSpace(id);
  }

  /** Exact (case-insensitive) name or id; categories are deliberately not accepted when editing. */
  private findStatus(statuses: StatusesTable[], ref: string, spaceKey: string): StatusesTable {
    const v = ref.trim();
    const found = statuses.find((s) => s.id === v) ?? statuses.find((s) => s.name.toLowerCase() === v.toLowerCase());
    if (found) return found;
    throw notFound(`Status "${v}" in ${spaceKey}`, `Statuses: ${statuses.map((s) => `"${s.name}" (${s.category})`).join(", ")}.`);
  }

  private checkStatusName(statuses: StatusesTable[], raw: string, spaceKey: string, selfId?: string): string {
    const name = raw.trim();
    if (!name) throw invalid("Status name can't be empty.", 'Pass a short name such as "In QA".');
    if (name.length > 40) throw invalid("Status name is too long (max 40 characters).", "Use a short name and put details in `description`.");
    const clash = statuses.find((s) => s.id !== selfId && s.name.toLowerCase() === name.toLowerCase());
    if (clash) {
      throw new TaskerError("CONFLICT", `${spaceKey} already has a status named "${clash.name}".`, "Status names are unique per space (ignoring case); pick another name.");
    }
    return name;
  }

  /**
   * A space must not lose its last todo, in_progress or done status: creating tasks, claiming and
   * `status: "done"` resolve through those categories. Only categories the space had before are
   * enforced, so older spaces created without one of them stay editable.
   */
  private checkRequiredCategories(spaceKey: string, before: Pick<StatusesTable, "category">[], after: Pick<StatusesTable, "category">[]) {
    for (const c of REQUIRED_CATEGORIES) {
      if (before.some((s) => s.category === c) && !after.some((s) => s.category === c)) {
        throw invalid(`${spaceKey} must keep at least one "${c}" status.`, `Add another "${c}" status first, then retry.`);
      }
    }
  }

  /**
   * Keep completed_at consistent when a status's category flips between open and closed:
   * closing stamps tasks that weren't completed yet (and drops their leases), reopening clears it.
   */
  private async syncCompletion(db: Db, statusId: string, wasClosed: boolean, nowClosed: boolean): Promise<number> {
    if (wasClosed === nowClosed) return 0;
    const res = nowClosed
      ? await db
          .updateTable("tasks")
          .set({ completed_at: now(), lease_owner: null, lease_expires_at: null })
          .where("status_id", "=", statusId)
          .where("completed_at", "is", null)
          .executeTakeFirst()
      : await db.updateTable("tasks").set({ completed_at: null }).where("status_id", "=", statusId).where("completed_at", "is not", null).executeTakeFirst();
    return Number(res.numUpdatedRows);
  }

  private async renumberStatuses(db: Db, orderedIds: string[]) {
    for (const [i, id] of orderedIds.entries()) await db.updateTable("statuses").set({ position: i }).where("id", "=", id).execute();
  }

  // -------------------------------------------------------------------------
  // Tasks: read
  // -------------------------------------------------------------------------

  async queryTasks(input: QueryTasksInput): Promise<{ tasks: TaskSummary[]; total: number; has_more: boolean }> {
    if (input.view) input = await this.withViewFilters(input);
    const db = this.db;
    let q = this.taskQuery(db);
    let space: SpacesTable | null = null;
    if (input.space) {
      space = await this.resolveSpace(db, input.space);
      q = q.where("t.space_id", "=", space.id);
    }
    if (input.list) {
      const list = await this.resolveList(db, space, input.list);
      q = q.where("t.list_id", "=", list.id);
    }
    if (input.status?.length) {
      const cats = input.status.map((s) => s.trim().toLowerCase()).filter((s) => (STATUS_CATEGORIES as readonly string[]).includes(s));
      const names = input.status.map((s) => s.trim().toLowerCase());
      q = q.where((eb) =>
        eb.or([
          ...(cats.length ? [eb("st.category", "in", cats)] : []),
          eb(eb.fn("lower", ["st.name"]), "in", names),
        ]),
      );
    } else if (!input.include_closed) {
      q = q.where("st.category", "not in", [...CLOSED_CATEGORIES]);
    }
    if (!input.include_archived) q = q.where("t.archived_at", "is", null);
    if (input.assignee) {
      if (input.assignee.trim().toLowerCase() === "none") {
        q = q.where((eb) => eb.not(eb.exists(eb.selectFrom("task_assignees as a").select("a.task_id").whereRef("a.task_id", "=", "t.id"))));
      } else {
        const actorId = this.actorRef(input.assignee);
        q = q.where((eb) =>
          eb.exists(eb.selectFrom("task_assignees as a").select("a.task_id").whereRef("a.task_id", "=", "t.id").where("a.actor_id", "=", actorId)),
        );
      }
    }
    for (const tag of input.tags ?? []) {
      q = q.where((eb) =>
        eb.exists(eb.selectFrom("task_tags as tg").select("tg.task_id").whereRef("tg.task_id", "=", "t.id").where("tg.tag", "=", normalizeTag(tag))),
      );
    }
    if (input.priority?.length) q = q.where("t.priority", "in", input.priority.map(priorityToInt));
    if (input.parent) {
      if (input.parent.trim().toLowerCase() === "none") q = q.where("t.parent_id", "is", null);
      else q = q.where("t.parent_id", "=", (await this.resolveTaskRow(db, input.parent)).id);
    }
    if (input.text?.trim()) {
      const pattern = `%${input.text.trim().toLowerCase()}%`;
      q = q.where((eb) => eb.or([eb(eb.fn("lower", ["t.title"]), "like", pattern), eb(eb.fn("lower", ["t.description"]), "like", pattern)]));
    }
    if (input.due_before) q = q.where("t.due_at", "<=", normalizeDate(input.due_before, "due_before")!);
    if (input.updated_since) q = q.where("t.updated_at", ">=", normalizeDate(input.updated_since, "updated_since")!);
    for (const group of input.fields ? await this.fieldFilters(db, space, input.fields) : []) {
      q = q.where((eb) =>
        eb.exists(
          eb
            .selectFrom("task_field_values as fv")
            .select("fv.task_id")
            .whereRef("fv.task_id", "=", "t.id")
            .where((e) => e.or(group.map((g) => e.and([e("fv.field_id", "=", g.field_id), e("fv.value", "in", g.values)])))),
        ),
      );
    }

    switch (input.sort ?? "priority") {
      case "priority":
        q = q
          .orderBy(sql`case when t.priority is null then 1 else 0 end`)
          .orderBy("t.priority")
          .orderBy(sql`case when t.due_at is null then 1 else 0 end`)
          .orderBy("t.due_at")
          .orderBy("t.number");
        break;
      case "due":
        q = q.orderBy(sql`case when t.due_at is null then 1 else 0 end`).orderBy("t.due_at").orderBy("t.number");
        break;
      case "updated":
        q = q.orderBy("t.updated_at", "desc");
        break;
      case "created":
        q = q.orderBy("t.created_at", "desc");
        break;
      case "position":
        q = q.orderBy("st.position").orderBy("t.position").orderBy("t.number");
        break;
    }

    let rows = (await q.limit(5000).execute()) as TaskRow[];
    let summaries: TaskSummary[] | null = null;
    if (input.ready_only) {
      summaries = await this.hydrate(db, rows);
      summaries = summaries.filter((s) => !s.blocked && s.subtasks_open === 0 && !isClosed(s.status_category));
    }
    const limit = input.limit ?? 50;
    const offset = input.offset ?? 0;
    const total = summaries ? summaries.length : rows.length;
    const page = summaries ? summaries.slice(offset, offset + limit) : await this.hydrate(db, rows.slice(offset, offset + limit));
    return { tasks: page, total, has_more: offset + page.length < total };
  }

  async getTask(input: GetTaskInput | string): Promise<TaskDetail> {
    const args = typeof input === "string" ? { task: input } : input;
    const db = this.db;
    const base = await this.resolveTaskRow(db, args.task);
    const row = (await this.taskQuery(db).where("t.id", "=", base.id).executeTakeFirstOrThrow()) as TaskRow;
    const [summary] = await this.hydrate(db, [row]);

    const links = async (ids: string[]): Promise<TaskLink[]> => {
      if (!ids.length) return [];
      const rows = (await this.taskQuery(db).where("t.id", "in", ids).orderBy("t.number").execute()) as TaskRow[];
      return rows.map((r) => ({ ref: refOf(r), title: r.title, status: r.status_name, status_category: r.status_category as StatusCategory }));
    };

    const childIds = (
      await db.selectFrom("tasks").select("id").where("parent_id", "=", row.id).where("archived_at", "is", null).execute()
    ).map((r) => r.id);
    const dependsOn = (await db.selectFrom("task_dependencies").select("depends_on_id").where("task_id", "=", row.id).execute()).map((r) => r.depends_on_id);
    const blocking = (await db.selectFrom("task_dependencies").select("task_id").where("depends_on_id", "=", row.id).execute()).map((r) => r.task_id);

    const commentLimit = args.comment_limit ?? 50;
    const comments = commentLimit
      ? (
          await db
            .selectFrom("comments as c")
            .leftJoin("actors as a", "a.id", "c.author_id")
            .select(["c.id", "c.author_id", "a.kind as author_kind", "c.via", "c.kind", "c.body", "c.created_at"])
            .where("c.task_id", "=", row.id)
            .orderBy("c.id", "desc")
            .limit(commentLimit)
            .execute()
        )
          .reverse()
          .map(
            (c): CommentDTO => ({
              id: c.id,
              task_ref: refOf(row),
              author: c.author_id,
              author_kind: (c.author_kind as ActorKind | null) ?? null,
              via: c.via,
              kind: c.kind as CommentKind,
              body: c.body,
              created_at: c.created_at,
            }),
          )
      : [];
    const activityLimit = args.activity_limit ?? 20;
    const activity = activityLimit ? (await this.getActivity({ task: row.id, limit: activityLimit })).entries : [];

    return {
      ...summary!,
      description: row.description,
      start_at: row.start_at,
      estimate_minutes: row.estimate_minutes,
      metadata: parseJson(row.metadata),
      created_by: row.created_by,
      created_at: row.created_at,
      completed_at: row.completed_at,
      archived: row.archived_at !== null,
      version: row.version,
      lease: activeLease(row),
      parent: row.parent_id ? ((await links([row.parent_id]))[0] ?? null) : null,
      subtasks: await links(childIds),
      depends_on: await links(dependsOn),
      blocking: await links(blocking),
      comments,
      recent_activity: activity,
      checklist: await this.checklistItems(db, row.id),
      ...(await this.customReviewProcess(row.space_id)),
    };
  }

  /**
   * The review conventions for a task's space, but only when someone customised them: built-in
   * defaults are generic and would cost tokens on every get_task without telling agents anything.
   */
  private async customReviewProcess(spaceId: string): Promise<{ process?: { review: string; source: "space" | "instance" } }> {
    const rows = await this.db.selectFrom("playbooks").select(["scope", "body"]).where("name", "=", "review").where("scope", "in", [spaceId, INSTANCE_SCOPE]).execute();
    const row = rows.find((r) => r.scope === spaceId) ?? rows.find((r) => r.scope === INSTANCE_SCOPE);
    return row ? { process: { review: row.body, source: row.scope === INSTANCE_SCOPE ? "instance" : "space" } } : {};
  }

  /** Customised playbooks grouped by scope ("*" or space id), for get_overview. */
  private async customPlaybooksByScope(): Promise<Map<string, Partial<Record<PlaybookName, string>>>> {
    const out = new Map<string, Partial<Record<PlaybookName, string>>>();
    for (const r of await this.db.selectFrom("playbooks").select(["name", "scope", "body"]).execute()) {
      out.set(r.scope, { ...out.get(r.scope), [r.name as PlaybookName]: r.body });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Tasks: write
  // -------------------------------------------------------------------------

  async createTasks(input: CreateTasksInput): Promise<{ created: TaskSummary[] }> {
    const ids = await this.db.transaction().execute(async (trx) => {
      const parent = input.parent ? await this.resolveTaskRow(trx, input.parent) : null;
      let space: SpacesTable;
      let list: ListsTable;
      if (parent) {
        space = await this.spaceById(trx, parent.space_id);
        list = input.list ? await this.resolveList(trx, space, input.list) : await this.listById(trx, parent.list_id);
      } else if (input.list && !input.space) {
        list = await this.resolveList(trx, null, input.list);
        space = await this.spaceById(trx, list.space_id);
      } else {
        space = await this.requireSpace(trx, input.space);
        list = input.list ? await this.resolveList(trx, space, input.list) : await this.defaultList(trx, space);
      }
      if (list.space_id !== space.id) throw invalid(`List "${list.name}" is not in space ${space.key}.`);
      const statuses = await this.statusesFor(trx, space.id);

      const created: string[] = [];
      const insert = async (node: NewTaskInput, parentId: string | null) => {
        const number = await this.nextNumber(trx, space.id);
        const status = node.status ? this.resolveStatus(statuses, node.status, space.key) : defaultStatus(statuses);
        const ts = now();
        const id = newId("tsk");
        await trx
          .insertInto("tasks")
          .values({
            id,
            space_id: space.id,
            list_id: list.id,
            parent_id: parentId,
            number,
            title: node.title.trim(),
            description: node.description ?? null,
            status_id: status.id,
            priority: node.priority ? priorityToInt(node.priority) : null,
            due_at: normalizeDate(node.due_at, "due_at") ?? null,
            start_at: normalizeDate(node.start_at, "start_at") ?? null,
            estimate_minutes: node.estimate_minutes ?? null,
            position: number * 1024,
            metadata: node.metadata ? JSON.stringify(node.metadata) : null,
            lease_owner: null,
            lease_expires_at: null,
            created_by: this.actor.id,
            created_at: ts,
            updated_at: ts,
            completed_at: isClosed(status.category) ? ts : null,
            archived_at: null,
            version: 1,
          })
          .execute();
        for (const a of new Set((node.assignees ?? []).map((a) => this.actorRef(a)))) {
          await this.ensureActor(trx, a);
          await trx.insertInto("task_assignees").values({ task_id: id, actor_id: a, assigned_at: ts }).execute();
        }
        for (const tag of new Set((node.tags ?? []).map(normalizeTag).filter(Boolean))) {
          await trx.insertInto("task_tags").values({ task_id: id, tag }).execute();
        }
        await this.insertChecklistItems(trx, id, node.checklist ?? [], 0, ts);
        for (const dep of node.depends_on ?? []) {
          const target = await this.resolveTaskRow(trx, dep);
          await trx.insertInto("task_dependencies").values({ task_id: id, depends_on_id: target.id, created_at: ts }).execute();
        }
        if (node.fields) await this.writeFieldValues(trx, space, id, node.fields);
        const ref = `${space.key}-${number}`;
        await this.log(trx, { task_id: id, space_id: space.id, action: "created", summary: `${this.who} created ${ref} "${node.title.trim()}"` });
        created.push(id);
        for (const sub of node.subtasks ?? []) await insert(sub, id);
      };
      for (const node of input.tasks) await insert(node, parent?.id ?? null);
      return created;
    });

    const rows = (await this.taskQuery(this.db).where("t.id", "in", ids).orderBy("t.number").execute()) as TaskRow[];
    return { created: await this.hydrate(this.db, rows) };
  }

  async updateTask(input: UpdateTaskInput): Promise<TaskDetail> {
    const id = await this.db.transaction().execute(async (trx) => {
      const row = await this.resolveTaskRow(trx, input.task);
      const ref = refOf(row);
      if (input.expected_version !== undefined && input.expected_version !== row.version) {
        throw new TaskerError(
          "CONFLICT",
          `${ref} has changed (version ${row.version}, you expected ${input.expected_version}).`,
          "Re-read the task with get_task, then retry your update.",
        );
      }
      const space = await this.spaceById(trx, row.space_id);
      const statuses = await this.statusesFor(trx, space.id);
      const patch: Partial<TasksTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      const set = <K extends keyof TasksTable>(field: K, value: TasksTable[K], label: string = field, display?: [unknown, unknown]) => {
        if (row[field] === value) return;
        patch[field] = value;
        changes[label] = display ?? [row[field], value];
      };

      if (input.title !== undefined) set("title", input.title.trim());
      if (input.description !== undefined || input.append_description !== undefined) {
        let desc = input.description !== undefined ? input.description : row.description;
        if (input.append_description) desc = desc ? `${desc.trimEnd()}\n\n${input.append_description}` : input.append_description;
        set("description", desc || null, "description", ["(previous)", "(updated)"]);
      }
      if (input.status !== undefined) {
        const next = this.resolveStatus(statuses, input.status, space.key);
        if (next.id !== row.status_id) {
          set("status_id", next.id, "status", [row.status_name, next.name]);
          const wasClosed = isClosed(row.status_category);
          const nowClosed = isClosed(next.category);
          if (nowClosed && !wasClosed) {
            patch.completed_at = now();
            patch.lease_owner = null;
            patch.lease_expires_at = null;
          } else if (!nowClosed && wasClosed) {
            patch.completed_at = null;
          }
        }
      }
      if (input.priority !== undefined) {
        const p = input.priority === "none" ? null : priorityToInt(input.priority);
        set("priority", p, "priority", [intToPriority(row.priority), intToPriority(p)]);
      }
      if (input.due_at !== undefined) set("due_at", normalizeDate(input.due_at, "due_at") ?? null);
      if (input.start_at !== undefined) set("start_at", normalizeDate(input.start_at, "start_at") ?? null);
      if (input.estimate_minutes !== undefined) set("estimate_minutes", input.estimate_minutes);
      if (input.position !== undefined) set("position", input.position);
      if (input.archived !== undefined) {
        const archivedAt = input.archived ? (row.archived_at ?? now()) : null;
        set("archived_at", archivedAt, "archived", [row.archived_at !== null, input.archived]);
      }
      if (input.metadata !== undefined) {
        const merged: Record<string, unknown> = { ...(parseJson<Record<string, unknown>>(row.metadata) ?? {}) };
        for (const [k, v] of Object.entries(input.metadata)) {
          if (v === null) delete merged[k];
          else merged[k] = v;
        }
        const json = Object.keys(merged).length ? JSON.stringify(merged) : null;
        set("metadata", json, "metadata", [parseJson(row.metadata), parseJson(json)]);
      }
      let movedList: ListsTable | null = null;
      if (input.list !== undefined) {
        const list = await this.resolveList(trx, space, input.list);
        if (list.space_id !== row.space_id) throw invalid("Tasks can only move between lists in the same space.");
        if (list.id !== row.list_id) {
          set("list_id", list.id, "list", [row.list_name, list.name]);
          movedList = list;
        }
      }
      if (input.parent !== undefined) {
        if (input.parent === null) {
          set("parent_id", null, "parent", [row.parent_number ? `${row.space_key}-${row.parent_number}` : null, null]);
        } else {
          const parent = await this.resolveTaskRow(trx, input.parent);
          if (parent.space_id !== row.space_id) throw invalid("A subtask must be in the same space as its parent.");
          if (parent.id === row.id || (await this.descendantIds(trx, row.id)).includes(parent.id)) {
            throw invalid(`Making ${refOf(parent)} the parent of ${ref} would create a cycle.`);
          }
          set("parent_id", parent.id, "parent", [row.parent_number ? `${row.space_key}-${row.parent_number}` : null, refOf(parent)]);
        }
      }

      // Assignees
      const currentAssignees = (await trx.selectFrom("task_assignees").select("actor_id").where("task_id", "=", row.id).execute()).map((a) => a.actor_id);
      let nextAssignees = input.assignees ? input.assignees.map((a) => this.actorRef(a)) : [...currentAssignees];
      for (const a of input.add_assignees ?? []) nextAssignees.push(this.actorRef(a));
      const removeA = new Set((input.remove_assignees ?? []).map((a) => this.actorRef(a)));
      nextAssignees = [...new Set(nextAssignees)].filter((a) => !removeA.has(a));
      if (!sameSet(currentAssignees, nextAssignees)) {
        await trx.deleteFrom("task_assignees").where("task_id", "=", row.id).where("actor_id", "not in", nextAssignees.length ? nextAssignees : ["\u0000"]).execute();
        for (const a of nextAssignees.filter((a) => !currentAssignees.includes(a))) {
          await this.ensureActor(trx, a);
          await trx.insertInto("task_assignees").values({ task_id: row.id, actor_id: a, assigned_at: now() }).execute();
        }
        changes.assignees = [currentAssignees, nextAssignees];
      }

      // Tags
      const currentTags = (await trx.selectFrom("task_tags").select("tag").where("task_id", "=", row.id).execute()).map((t) => t.tag);
      let nextTags = input.tags ? input.tags.map(normalizeTag) : [...currentTags];
      for (const t of input.add_tags ?? []) nextTags.push(normalizeTag(t));
      const removeT = new Set((input.remove_tags ?? []).map(normalizeTag));
      nextTags = [...new Set(nextTags)].filter((t) => t && !removeT.has(t));
      if (!sameSet(currentTags, nextTags)) {
        await trx.deleteFrom("task_tags").where("task_id", "=", row.id).execute();
        for (const tag of nextTags) await trx.insertInto("task_tags").values({ task_id: row.id, tag }).execute();
        changes.tags = [currentTags, nextTags];
      }

      if (input.fields) Object.assign(changes, await this.writeFieldValues(trx, space, row.id, input.fields));

      const changed = Object.keys(changes).length > 0;
      if (changed) {
        await trx
          .updateTable("tasks")
          .set({ ...patch, updated_at: now(), version: row.version + 1 })
          .where("id", "=", row.id)
          .execute();
        if (movedList) {
          const desc = await this.descendantIds(trx, row.id);
          if (desc.length) await trx.updateTable("tasks").set({ list_id: movedList.id, updated_at: now() }).where("id", "in", desc).execute();
        }
        await this.log(trx, {
          task_id: row.id,
          space_id: row.space_id,
          action: changes.status ? "status_changed" : "updated",
          summary: `${this.who} updated ${ref}: ${describeChanges(changes)}`,
          changes,
        });
      }
      if (input.comment?.trim()) {
        await this.insertComment(trx, row, input.comment, input.comment_kind ?? "comment");
      }
      if (!changed && !input.comment?.trim()) {
        // Nothing to do; still return current state so the caller can see it.
      }
      return row.id;
    });
    return this.getTask(id);
  }

  /**
   * Claim = "I'm working on this now". Sets a time-limited lease, assigns the caller, and moves a
   * not-yet-started task into the first in_progress status. Without `task`, picks the best ready
   * task (assigned to you first, then unassigned) and claims it atomically, so parallel agents
   * never grab the same work.
   */
  async claimTask(input: ClaimTaskInput): Promise<{ claimed: TaskDetail | null; message: string }> {
    const leaseMinutes = input.lease_minutes ?? 60;
    if (input.task) {
      const row = await this.resolveTaskRow(this.db, input.task);
      const ref = refOf(row);
      if (isClosed(row.status_category)) throw invalid(`${ref} is already ${row.status_name}.`, "Reopen it with update_task (status) first if more work is needed.");
      if (!input.force) {
        const [summary] = await this.hydrate(this.db, [row]);
        if (summary!.blocked) {
          const detail = await this.getTask({ task: row.id, comment_limit: 0, activity_limit: 0 });
          const open = detail.depends_on.filter((d) => !isClosed(d.status_category)).map((d) => `${d.ref} (${d.status})`);
          throw new TaskerError("BLOCKED", `${ref} is blocked by ${open.join(", ")}.`, "Finish those first, or pass force: true.");
        }
        const lease = activeLease(row);
        if (lease && lease.owner !== this.actor.id) {
          throw new TaskerError("CONFLICT", `${ref} is claimed by ${lease.owner} until ${lease.expires_at}.`, "Pick another task, or pass force: true to take it over.");
        }
      }
      const ok = await this.db.transaction().execute((trx) => this.performClaim(trx, row.id, leaseMinutes, !!input.force));
      if (!ok) throw new TaskerError("CONFLICT", `${ref} was just claimed by someone else.`, "Pick another task.");
      return { claimed: await this.getTask(row.id), message: `Claimed ${ref} for ${leaseMinutes} minutes.` };
    }

    // Auto-pick: unleased work in backlog/todo/in_progress (an unleased in_progress task is abandoned
    // work worth resuming). Tasks in review wait on a human; tasks you already hold aren't "next".
    const candidates = await this.queryTasks({
      space: input.space,
      list: input.list,
      tags: input.tags,
      status: ["backlog", "todo", "in_progress"],
      ready_only: true,
      limit: 200,
    });
    const at = now();
    const eligible = candidates.tasks
      .filter((t) => t.assignees.length === 0 || t.assignees.includes(this.actor.id))
      .filter((t) => !t.lease_owner)
      .sort((a, b) => Number(b.assignees.includes(this.actor.id)) - Number(a.assignees.includes(this.actor.id)));
    for (const c of eligible) {
      const ok = await this.db.transaction().execute((trx) => this.performClaim(trx, c.id, leaseMinutes, false, at));
      if (ok) return { claimed: await this.getTask(c.id), message: `Claimed ${c.ref} for ${leaseMinutes} minutes.` };
    }
    const held = (await this.queryTasks({ assignee: "me", limit: 200 })).tasks.filter((t) => t.lease_owner === this.actor.id).map((t) => t.ref);
    return {
      claimed: null,
      message:
        "No ready, unclaimed tasks match." +
        (held.length ? ` You currently hold: ${held.join(", ")} (claim one by ref to renew its lease).` : "") +
        " Use query_tasks to inspect blocked or assigned work, or create_tasks to add more.",
    };
  }

  private async performClaim(trx: Db, taskId: string, leaseMinutes: number, force: boolean, at = now()): Promise<boolean> {
    const expires = new Date(Date.parse(at) + leaseMinutes * 60_000).toISOString();
    let upd = trx.updateTable("tasks").set({ lease_owner: this.actor.id, lease_expires_at: expires }).where("id", "=", taskId);
    if (!force) {
      upd = upd.where((eb) =>
        eb.or([eb("lease_owner", "is", null), eb("lease_owner", "=", this.actor.id), eb("lease_expires_at", "<=", at)]),
      );
    }
    const res = await upd.executeTakeFirst();
    if (Number(res.numUpdatedRows) === 0) return false;

    const row = await this.resolveTaskRow(trx, taskId);
    const changes: Record<string, [unknown, unknown]> = { lease: [null, `${this.actor.id} until ${expires}`] };
    const patch: Partial<TasksTable> = { updated_at: now(), version: row.version + 1 };
    if (row.status_category === "backlog" || row.status_category === "todo") {
      const statuses = await this.statusesFor(trx, row.space_id);
      const inProgress = statuses.find((s) => s.category === "in_progress");
      if (inProgress) {
        patch.status_id = inProgress.id;
        changes.status = [row.status_name, inProgress.name];
      }
    }
    await trx.updateTable("tasks").set(patch).where("id", "=", taskId).execute();
    await this.ensureActor(trx, this.actor.id);
    const assigned = await trx.selectFrom("task_assignees").select("actor_id").where("task_id", "=", taskId).where("actor_id", "=", this.actor.id).executeTakeFirst();
    if (!assigned) {
      await trx.insertInto("task_assignees").values({ task_id: taskId, actor_id: this.actor.id, assigned_at: now() }).execute();
      changes.assignees = ["", `+${this.actor.id}`];
    }
    await this.log(trx, { task_id: taskId, space_id: row.space_id, action: "claimed", summary: `${this.who} claimed ${refOf(row)}`, changes });
    return true;
  }

  async releaseTask(input: ReleaseTaskInput): Promise<TaskDetail> {
    const row = await this.resolveTaskRow(this.db, input.task);
    const lease = activeLease(row);
    if (lease && lease.owner !== this.actor.id) {
      throw new TaskerError("CONFLICT", `${refOf(row)} is claimed by ${lease.owner}, not you.`, "Only the lease owner can release it before it expires.");
    }
    await this.db.transaction().execute(async (trx) => {
      await trx.updateTable("tasks").set({ lease_owner: null, lease_expires_at: null, updated_at: now() }).where("id", "=", row.id).execute();
      await this.log(trx, { task_id: row.id, space_id: row.space_id, action: "released", summary: `${this.who} released ${refOf(row)}` });
    });
    if (input.status || input.unassign || input.comment) {
      return this.updateTask({
        task: row.id,
        status: input.status,
        remove_assignees: input.unassign ? [this.actor.id] : undefined,
        comment: input.comment,
        comment_kind: "progress",
      });
    }
    return this.getTask(row.id);
  }

  async addComment(input: AddCommentInput): Promise<CommentDTO> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.resolveTaskRow(trx, input.task);
      return this.insertComment(trx, row, input.body, input.kind ?? "comment");
    });
  }

  async setDependency(input: SetDependencyInput): Promise<TaskDetail> {
    const id = await this.db.transaction().execute(async (trx) => {
      const task = await this.resolveTaskRow(trx, input.task);
      const dep = await this.resolveTaskRow(trx, input.depends_on);
      if (task.id === dep.id) throw invalid("A task cannot depend on itself.");
      if (input.remove) {
        const res = await trx.deleteFrom("task_dependencies").where("task_id", "=", task.id).where("depends_on_id", "=", dep.id).executeTakeFirst();
        if (Number(res.numDeletedRows) > 0) {
          await this.log(trx, { task_id: task.id, space_id: task.space_id, action: "dependency_removed", summary: `${this.who} removed: ${refOf(task)} no longer depends on ${refOf(dep)}` });
        }
        return task.id;
      }
      const exists = await trx.selectFrom("task_dependencies").select("task_id").where("task_id", "=", task.id).where("depends_on_id", "=", dep.id).executeTakeFirst();
      if (exists) return task.id;
      if (await this.dependsTransitively(trx, dep.id, task.id)) {
        throw invalid(`${refOf(dep)} already (indirectly) depends on ${refOf(task)}; adding this would create a cycle.`);
      }
      await trx.insertInto("task_dependencies").values({ task_id: task.id, depends_on_id: dep.id, created_at: now() }).execute();
      await this.log(trx, { task_id: task.id, space_id: task.space_id, action: "dependency_added", summary: `${this.who} made ${refOf(task)} depend on ${refOf(dep)}` });
      return task.id;
    });
    return this.getTask({ task: id, comment_limit: 0, activity_limit: 0 });
  }

  // -------------------------------------------------------------------------
  // Saved views (TASKER-6): named, shared query_tasks filters. Anyone can edit them (no roles yet).
  // Filters are stored as given (names, not ids) so views survive renames where possible, and
  // "me" is resolved per viewer when the view runs.
  // -------------------------------------------------------------------------

  /** Every view, or one space's views plus the instance-wide ones. Instance-wide first, then by space and position. */
  async listViews(input: ListViewsInput = {}): Promise<ViewDTO[]> {
    const sp = input.space ? await this.resolveSpace(this.db, input.space) : null;
    let q = this.viewQuery(this.db);
    if (sp) q = q.where("v.scope", "in", [sp.id, INSTANCE_SCOPE]);
    const rows = await q
      .orderBy(sql`case when v.scope = ${INSTANCE_SCOPE} then 0 else 1 end`)
      .orderBy("s.key")
      .orderBy("v.position")
      .orderBy("v.name")
      .execute();
    return rows.map(viewDto);
  }

  async createView(input: CreateViewInput): Promise<ViewDTO> {
    const name = viewName(input.name);
    const id = await this.db.transaction().execute(async (trx) => {
      const sp = input.space ? await this.resolveSpace(trx, input.space) : null;
      const scope = sp?.id ?? INSTANCE_SCOPE;
      const filters = await this.checkViewFilters(trx, input.filters, sp);
      await this.assertViewNameFree(trx, scope, name, sp);
      const max = await trx.selectFrom("saved_views").select((eb) => eb.fn.max("position").as("p")).where("scope", "=", scope).executeTakeFirst();
      const ts = now();
      const id = newId("view");
      await trx
        .insertInto("saved_views")
        .values({ id, name, scope, filters: JSON.stringify(filters), position: Number(max?.p ?? -1) + 1, created_by: this.actor.id, created_at: ts, updated_at: ts })
        .execute();
      await this.log(trx, {
        space_id: sp?.id,
        action: "view_created",
        summary: `${this.who} saved view "${name}" ${sp ? `in ${sp.key}` : "for the whole instance"}: ${describeViewFilters(filters)}`,
        changes: { filters: [null, filters] },
      });
      return id;
    });
    return this.viewById(this.db, id);
  }

  async updateView(input: UpdateViewInput): Promise<ViewDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const row = await this.resolveView(trx, input.view);
      const sp = row.scope === INSTANCE_SCOPE ? null : await this.spaceById(trx, row.scope);
      const patch: Partial<SavedViewsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      const parts: string[] = [];
      if (input.name !== undefined) {
        const name = viewName(input.name);
        if (name !== row.name) {
          await this.assertViewNameFree(trx, row.scope, name, sp, row.id);
          patch.name = name;
          changes.name = [row.name, name];
          parts.push(`renamed to "${name}"`);
        }
      }
      if (input.filters !== undefined) {
        const before = storedViewFilters(row.filters);
        const filters = await this.checkViewFilters(trx, input.filters, sp);
        const json = JSON.stringify(filters);
        if (json !== JSON.stringify(before)) {
          patch.filters = json;
          changes.filters = [before, filters];
          parts.push(`filters now ${describeViewFilters(filters)}`);
        }
      }
      if (input.position !== undefined && input.position !== row.position) {
        patch.position = input.position;
        changes.position = [row.position, input.position];
        parts.push(`position ${row.position} → ${input.position}`);
      }
      if (parts.length) {
        await trx.updateTable("saved_views").set({ ...patch, updated_at: now() }).where("id", "=", row.id).execute();
        await this.log(trx, {
          space_id: sp?.id,
          action: "view_updated",
          summary: `${this.who} updated view "${row.name}"${sp ? ` in ${sp.key}` : ""}: ${parts.join("; ")}`,
          changes,
        });
      }
      return row.id;
    });
    return this.viewById(this.db, id);
  }

  async deleteView(input: DeleteViewInput): Promise<{ deleted: ViewDTO }> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.resolveView(trx, input.view);
      const dto = await this.viewById(trx, row.id);
      await trx.deleteFrom("saved_views").where("id", "=", row.id).execute();
      await this.log(trx, {
        space_id: row.scope === INSTANCE_SCOPE ? undefined : row.scope,
        action: "view_deleted",
        summary: `${this.who} deleted view "${dto.name}"${dto.space ? ` in ${dto.space}` : ""}`,
        changes: { filters: [dto.filters, null] },
      });
      return { deleted: dto };
    });
  }

  /** Run a saved view's filters through queryTasks as the calling actor ("me" = the caller). */
  async queryView(input: QueryViewInput): Promise<{ view: ViewDTO; tasks: TaskSummary[]; total: number; has_more: boolean }> {
    const row = await this.resolveView(this.db, input.view);
    const view = await this.viewById(this.db, row.id);
    return { view, ...(await this.queryTasks({ view: row.id, limit: input.limit, offset: input.offset })) };
  }

  /** query_tasks with `view`: the view's filters, overridden by any argument the caller passed. */
  private async withViewFilters(input: QueryTasksInput): Promise<QueryTasksInput> {
    const { view, ...explicit } = input;
    const row = await this.resolveView(this.db, view!);
    const base: QueryTasksInput = storedViewFilters(row.filters);
    // A space view without its own space filter is about that space.
    if (!base.space && row.scope !== INSTANCE_SCOPE) base.space = (await this.spaceById(this.db, row.scope)).key;
    const overrides = Object.fromEntries(Object.entries(explicit).filter(([, v]) => v !== undefined));
    return { ...base, ...overrides };
  }

  private viewQuery(db: Db) {
    return db
      .selectFrom("saved_views as v")
      .leftJoin("spaces as s", "s.id", "v.scope")
      .select(["v.id", "v.name", "v.scope", "v.filters", "v.position", "v.created_by", "v.created_at", "v.updated_at", "s.key as space_key"]);
  }

  private async viewById(db: Db, id: string): Promise<ViewDTO> {
    return viewDto(await this.viewQuery(db).where("v.id", "=", id).executeTakeFirstOrThrow());
  }

  /** A view by id, by "KEY/name", or by name (case-insensitive) when that is unambiguous. */
  private async resolveView(db: Db, ref: string): Promise<SavedViewsTable> {
    const r = ref.trim();
    if (r.startsWith("view_")) {
      const row = await db.selectFrom("saved_views").selectAll().where("id", "=", r).executeTakeFirst();
      if (row) return row;
    }
    let name = r;
    let scope: string | null = null;
    const slash = r.indexOf("/");
    if (slash > 0) {
      const sp = await db.selectFrom("spaces").select("id").where("key", "=", r.slice(0, slash).trim().toUpperCase()).executeTakeFirst();
      if (sp) {
        scope = sp.id;
        name = r.slice(slash + 1).trim();
      }
    }
    let q = db.selectFrom("saved_views").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()));
    if (scope) q = q.where("scope", "=", scope);
    const matches = await q.execute();
    if (matches.length === 1) return matches[0]!;
    const all = (await this.viewQuery(db).orderBy("v.name").execute()).map(viewDto);
    const label = (v: ViewDTO) => (v.space ? `${v.space}/${v.name}` : v.name);
    if (matches.length > 1) {
      const options = all.filter((v) => matches.some((m) => m.id === v.id)).map((v) => `"${label(v)}" (${v.id})`);
      throw new TaskerError("AMBIGUOUS", `Several saved views are named "${name}".`, `Use "KEY/name" or the view id: ${options.join(", ")}.`);
    }
    throw notFound(
      `Saved view "${r}"`,
      all.length ? `Saved views: ${all.map((v) => `"${label(v)}"`).join(", ")}.` : "No saved views exist yet; people save them from the web UI.",
    );
  }

  private async assertViewNameFree(db: Db, scope: string, name: string, sp: SpacesTable | null, exceptId?: string) {
    let q = db
      .selectFrom("saved_views")
      .select(["id", "name"])
      .where("scope", "=", scope)
      .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()));
    if (exceptId) q = q.where("id", "!=", exceptId);
    const dup = await q.executeTakeFirst();
    if (dup) {
      throw new TaskerError(
        "CONFLICT",
        `A saved view named "${dup.name}" already exists ${sp ? `in ${sp.key}` : "instance-wide"}.`,
        `Pick another name, or update the existing view (${dup.id}) instead.`,
      );
    }
  }

  /** Validate filters against the query_tasks shape and check that the space/list they name exist. */
  private async checkViewFilters(db: Db, raw: unknown, sp: SpacesTable | null): Promise<ViewFilters> {
    const parsed = viewFilters.safeParse(raw ?? {});
    if (!parsed.success) {
      throw invalid(
        "Invalid view filters.",
        `Allowed filters: ${Object.keys(viewFilters.shape).join(", ")}; each takes the same values as query_tasks.`,
        parsed.error.issues,
      );
    }
    const filters = compactViewFilters(parsed.data);
    let space = sp;
    if (filters.space) {
      const fsp = await this.resolveSpace(db, filters.space);
      if (sp && fsp.id !== sp.id) {
        throw invalid(`A view in ${sp.key} can't filter on space ${fsp.key}.`, `Drop the space filter, or save the view in ${fsp.key} or instance-wide.`);
      }
      space = fsp;
    }
    if (filters.list) await this.resolveList(db, space, filters.list);
    if (filters.assignee && !["me", "none"].includes(filters.assignee.trim().toLowerCase())) normalizeActorId(filters.assignee);
    return filters;
  }

  // -------------------------------------------------------------------------
  // Checklists (TASKER-13)
  // -------------------------------------------------------------------------

  /**
   * Add, tick, untick, rename, move and remove checklist items in one transaction with one
   * activity entry. Item refs (index, text or id) resolve against the checklist as it was
   * before this call, so indexes from get_task stay valid even when the call adds or removes items.
   */
  async editChecklist(input: EditChecklistInput): Promise<{ task: string; done: number; total: number; checklist: ChecklistItemDTO[] }> {
    const ops = [input.add, input.check, input.uncheck, input.remove, input.rename, input.move];
    if (!ops.some((o) => o?.length)) {
      throw invalid("Nothing to change.", "Pass at least one of add, check, uncheck, remove, rename or move.");
    }
    const added = (input.add ?? []).map((t) => t.trim());
    if (added.some((t) => !t)) throw invalid("Checklist item text cannot be empty.", "Pass non-empty strings in add.");

    const result = await this.db.transaction().execute(async (trx) => {
      const row = await this.resolveTaskRow(trx, input.task);
      const ref = refOf(row);
      const items = await this.checklistRows(trx, row.id);
      const before = progressOf(items);
      const resolve = (r: string | number) => resolveChecklistItem(items, r, ref);

      const ts = now();
      const ticked = new Map<string, string>();
      const unticked = new Map<string, string>();
      const renamed: string[] = [];
      const moved: string[] = [];
      const removed = new Map<string, string>();
      const patches = new Map<string, Partial<ChecklistItemsTable>>();
      const patch = (id: string, p: Partial<ChecklistItemsTable>) => patches.set(id, { ...patches.get(id), ...p, updated_at: ts });

      for (const r of input.check ?? []) {
        const it = resolve(r);
        if (it.checked === 1 || ticked.has(it.id)) continue;
        patch(it.id, { checked: 1, checked_by: this.actor.id, checked_at: ts });
        ticked.set(it.id, it.text);
      }
      for (const r of input.uncheck ?? []) {
        const it = resolve(r);
        if (ticked.has(it.id)) {
          // Ticked and unticked in the same call: they cancel out.
          ticked.delete(it.id);
          const { checked: _c, checked_by: _b, checked_at: _a, ...rest } = patches.get(it.id)!;
          patches.set(it.id, rest);
          continue;
        }
        if (it.checked === 0 || unticked.has(it.id)) continue;
        patch(it.id, { checked: 0, checked_by: null, checked_at: null });
        unticked.set(it.id, it.text);
      }
      for (const { item, text } of input.rename ?? []) {
        const it = resolve(item);
        const next = text.trim();
        if (!next) throw invalid("Checklist item text cannot be empty.", "To delete an item, use remove instead.");
        if (next === (patches.get(it.id)?.text ?? it.text)) continue;
        patch(it.id, { text: next });
        renamed.push(`"${clip(it.text)}" → "${clip(next)}"`);
      }
      for (const r of input.remove ?? []) {
        const it = resolve(r);
        removed.set(it.id, it.text);
      }

      // Reorder in memory, then rewrite the positions that changed.
      const order = items.filter((it) => !removed.has(it.id));
      for (const { item, position } of input.move ?? []) {
        const it = resolve(item);
        if (removed.has(it.id)) continue;
        const from = order.findIndex((o) => o.id === it.id);
        const to = Math.min(position, order.length) - 1;
        if (from === to) continue;
        order.splice(from, 1);
        order.splice(to, 0, it);
        moved.push(`"${clip(it.text)}" to ${to + 1}`);
      }
      if (moved.length) order.forEach((it, i) => it.position !== i && patch(it.id, { position: i }));

      for (const id of removed.keys()) {
        patches.delete(id);
        ticked.delete(id);
        unticked.delete(id);
      }
      if (removed.size) await trx.deleteFrom("checklist_items").where("id", "in", [...removed.keys()]).execute();
      for (const [id, p] of patches) {
        if (Object.keys(p).length > 1) await trx.updateTable("checklist_items").set(p).where("id", "=", id).execute();
      }
      const maxPos = order.reduce((m, it) => Math.max(m, patches.get(it.id)?.position ?? it.position), -1);
      await this.insertChecklistItems(trx, row.id, added, maxPos + 1, ts);

      const quote = (texts: Iterable<string>) => [...texts].map((t) => `"${clip(t)}"`).join(", ");
      const parts: string[] = [];
      if (added.length) parts.push(added.length > 3 ? `added ${added.length} items` : `added ${quote(added)}`);
      if (ticked.size) parts.push(`ticked ${quote(ticked.values())}`);
      if (unticked.size) parts.push(`unticked ${quote(unticked.values())}`);
      if (renamed.length) parts.push(`renamed ${renamed.join(", ")}`);
      if (moved.length) parts.push(`moved ${moved.join(", ")}`);
      if (removed.size) parts.push(`removed ${quote(removed.values())}`);

      const checklist = await this.checklistItems(trx, row.id);
      const after = { done: checklist.filter((c) => c.checked).length, total: checklist.length };
      if (parts.length) {
        await trx.updateTable("tasks").set({ updated_at: ts }).where("id", "=", row.id).execute();
        await this.log(trx, {
          task_id: row.id,
          space_id: row.space_id,
          action: "checklist_edited",
          summary: `${this.who} ${parts.join("; ")} on ${ref} (${after.done}/${after.total})`,
          changes: { checklist: [`${before.done}/${before.total}`, `${after.done}/${after.total}`] },
        });
      }
      // Nothing changed (everything was already in the requested state): no activity entry.
      return { task: ref, ...after, checklist };
    });
    return result;
  }

  private checklistRows(db: Db, taskId: string): Promise<ChecklistItemsTable[]> {
    return db.selectFrom("checklist_items").selectAll().where("task_id", "=", taskId).orderBy("position").orderBy("id").execute();
  }

  private async checklistItems(db: Db, taskId: string): Promise<ChecklistItemDTO[]> {
    return (await this.checklistRows(db, taskId)).map((r, i) => ({
      id: r.id,
      index: i + 1,
      text: r.text,
      checked: Number(r.checked) === 1,
      checked_by: r.checked_by,
      checked_at: r.checked_at,
    }));
  }

  private async insertChecklistItems(db: Db, taskId: string, texts: string[], startPosition: number, ts: string) {
    const rows = texts.map((t) => t.trim()).filter(Boolean);
    for (const [i, text] of rows.entries()) {
      await db
        .insertInto("checklist_items")
        .values({
          id: newId("chk"),
          task_id: taskId,
          text,
          position: startPosition + i,
          checked: 0,
          checked_by: null,
          checked_at: null,
          created_by: this.actor.id,
          created_at: ts,
          updated_at: ts,
        })
        .execute();
    }
  }

  // -------------------------------------------------------------------------
  // Custom fields (TASKER-14). Typed per-space fields; values live in task_field_values as
  // normalised text so equality filters work identically on every dialect.
  // -------------------------------------------------------------------------

  async listFields(input: ListFieldsInput): Promise<FieldDTO[]> {
    const space = await this.resolveSpace(this.db, input.space);
    return (await this.fieldsFor(this.db, space.id, !!input.include_archived)).map((f) => fieldDto(f, space.key));
  }

  async createField(input: CreateFieldInput): Promise<FieldDTO> {
    const name = input.name.trim();
    if (!name) throw invalid("Field name is empty.", 'Pass a short name such as "Effort".');
    const type = input.type;
    let options: string[] | null = null;
    if (type === "select") {
      if (!input.options?.length) throw invalid(`Select field "${name}" needs options.`, 'Pass `options`, e.g. ["Low", "Medium", "High"].');
      options = cleanOptions(input.options);
    } else if (input.options !== undefined) {
      throw invalid(`Only select fields take options; "${name}" is a ${type} field.`, 'Drop `options`, or use type "select".');
    }
    const created = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      await this.assertFieldNameFree(trx, space, name);
      const max = await trx.selectFrom("custom_fields").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
      const ts = now();
      const row: CustomFieldsTable = {
        id: newId("fld"),
        space_id: space.id,
        name,
        type,
        options: options ? JSON.stringify(options) : null,
        description: input.description?.trim() || null,
        position: Number(max?.p ?? -1) + 1,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
      };
      await trx.insertInto("custom_fields").values(row).execute();
      await this.log(trx, {
        space_id: space.id,
        action: "field_created",
        summary: `${this.who} created ${type} field "${name}" in ${space.key}${options ? ` (options: ${options.join(", ")})` : ""}`,
      });
      return { row, key: space.key };
    });
    return fieldDto(created.row, created.key);
  }

  async updateField(input: UpdateFieldInput): Promise<FieldDTO> {
    const result = await this.db.transaction().execute(async (trx) => {
      const space = await this.resolveSpace(trx, input.space);
      const field = await this.resolveField(trx, space, input.field);
      const patch: Partial<CustomFieldsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};

      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw invalid("Field name is empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        if (name !== field.name) {
          if (name.toLowerCase() !== field.name.toLowerCase()) await this.assertFieldNameFree(trx, space, name);
          patch.name = name;
          changes.name = [field.name, name];
        }
      }
      if (input.options !== undefined) {
        if (field.type !== "select") {
          throw invalid(`Only select fields have options; "${field.name}" is a ${field.type} field.`, "Drop `options`. A field's type can't be changed.");
        }
        if (!input.options.length) throw invalid(`Select field "${field.name}" needs at least one option.`, "Archive the field instead if it's no longer used.");
        const next = cleanOptions(input.options);
        const prev = parseJson<string[]>(field.options) ?? [];
        const renames: [string, string][] = [];
        const removed: string[] = [];
        for (const old of prev) {
          const match = next.find((o) => o.toLowerCase() === old.toLowerCase());
          if (!match) removed.push(old);
          else if (match !== old) renames.push([old, match]);
        }
        if (removed.length) {
          const used = await trx
            .selectFrom("task_field_values as fv")
            .innerJoin("tasks as t", "t.id", "fv.task_id")
            .select(["fv.value", "t.number"])
            .where("fv.field_id", "=", field.id)
            .where("fv.value", "in", removed)
            .orderBy("t.number")
            .execute();
          if (used.length) {
            const refs = used.map((u) => `${space.key}-${u.number}`);
            const values = [...new Set(used.map((u) => `"${u.value}"`))];
            throw invalid(
              `Can't remove option${values.length === 1 ? "" : "s"} ${values.join(", ")} from "${field.name}": ${used.length} task${used.length === 1 ? " uses" : "s use"} ${values.length === 1 ? "it" : "them"}.`,
              `Set those tasks to another value (or null) with update_task first: ${refs.slice(0, 20).join(", ")}${refs.length > 20 ? ", ..." : ""}. To rename an option in place, change only its case.`,
            );
          }
        }
        for (const [from, to] of renames) {
          await trx.updateTable("task_field_values").set({ value: to }).where("field_id", "=", field.id).where("value", "=", from).execute();
        }
        if (JSON.stringify(prev) !== JSON.stringify(next)) {
          patch.options = JSON.stringify(next);
          changes.options = [prev, next];
        }
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== field.description) {
          patch.description = desc;
          changes.description = [field.description, desc];
        }
      }
      if (input.position !== undefined && input.position !== field.position) {
        patch.position = input.position;
        changes.position = [field.position, input.position];
      }
      if (input.archived !== undefined && input.archived !== (field.archived_at !== null)) {
        patch.archived_at = input.archived ? now() : null;
        changes.archived = [field.archived_at !== null, input.archived];
      }

      if (Object.keys(changes).length) {
        await trx.updateTable("custom_fields").set({ ...patch, updated_at: now() }).where("id", "=", field.id).execute();
        await this.log(trx, {
          space_id: space.id,
          action: "field_updated",
          summary: `${this.who} updated field "${field.name}" in ${space.key}: ${describeChanges(changes)}`,
          changes,
        });
      }
      return { id: field.id, key: space.key };
    });
    const row = await this.db.selectFrom("custom_fields").selectAll().where("id", "=", result.id).executeTakeFirstOrThrow();
    return fieldDto(row, result.key);
  }

  private fieldsFor(db: Db, spaceId: string, includeArchived = false): Promise<CustomFieldsTable[]> {
    let q = db.selectFrom("custom_fields").selectAll().where("space_id", "=", spaceId);
    if (!includeArchived) q = q.where("archived_at", "is", null);
    return q.orderBy("position").orderBy("id").execute();
  }

  private async assertFieldNameFree(db: Db, space: SpacesTable, name: string) {
    const dup = await db
      .selectFrom("custom_fields")
      .select(["id", "name", "archived_at"])
      .where("space_id", "=", space.id)
      .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()))
      .executeTakeFirst();
    if (dup) {
      throw new TaskerError(
        "CONFLICT",
        `Field "${dup.name}" already exists in ${space.key}${dup.archived_at ? " (archived)" : ""}.`,
        dup.archived_at
          ? `Restore it with update_field (field: "${dup.name}", archived: false), or pick another name.`
          : `Pick another name, or use the existing field (${dup.id}).`,
      );
    }
  }

  /** Resolve a field by id or case-insensitive name within a space (archived ones included). */
  private async resolveField(db: Db, space: SpacesTable, ref: string): Promise<CustomFieldsTable> {
    const r = ref.trim();
    const all = await this.fieldsFor(db, space.id, true);
    const found = all.find((f) => f.id === r) ?? all.find((f) => f.name.toLowerCase() === r.toLowerCase());
    if (found) return found;
    throw notFound(`Field "${r}" in ${space.key}`, fieldsHint(all, space.key));
  }

  /**
   * Validate and store custom field values for one task. Returns activity `changes` for the values
   * that actually changed. `null` (or an empty text value) clears a value.
   */
  private async writeFieldValues(db: Db, space: SpacesTable, taskId: string, input: Record<string, string | number | null>) {
    const changes: Record<string, [unknown, unknown]> = {};
    const entries = Object.entries(input);
    if (!entries.length) return changes;
    const all = await this.fieldsFor(db, space.id, true);
    const current = new Map(
      (await db.selectFrom("task_field_values").select(["field_id", "value"]).where("task_id", "=", taskId).execute()).map((v) => [v.field_id, v.value]),
    );
    for (const [name, raw] of entries) {
      const key = name.trim();
      const field = all.find((f) => f.id === key) ?? all.find((f) => f.name.toLowerCase() === key.toLowerCase());
      if (!field) throw invalid(`Unknown field "${name}" in ${space.key}.`, fieldsHint(all, space.key));
      if (field.archived_at) {
        throw invalid(`Field "${field.name}" in ${space.key} is archived.`, `Restore it with update_field (archived: false) first. ${fieldsHint(all, space.key)}`);
      }
      const next = raw === null ? null : normalizeFieldValue(field, raw);
      const prev = current.get(field.id) ?? null;
      if (prev === next) continue;
      if (prev !== null) await db.deleteFrom("task_field_values").where("task_id", "=", taskId).where("field_id", "=", field.id).execute();
      if (next !== null) {
        await db.insertInto("task_field_values").values({ task_id: taskId, field_id: field.id, value: next }).execute();
        current.set(field.id, next);
      } else current.delete(field.id);
      changes[`field ${field.name}`] = [prev === null ? null : fieldValueOut(field.type, prev), next === null ? null : fieldValueOut(field.type, next)];
    }
    return changes;
  }

  /**
   * Turn a query_tasks `fields` filter into one group per requested name: a task must match every
   * group, and within a group any (field id, normalised value) pair. Without `space`, a name matches
   * the field of that name in every space.
   */
  private async fieldFilters(db: Db, space: SpacesTable | null, filter: Record<string, string | number | (string | number)[]>) {
    const groups: { field_id: string; values: string[] }[][] = [];
    const entries = Object.entries(filter);
    if (!entries.length) return groups;
    let q = db.selectFrom("custom_fields").selectAll();
    if (space) q = q.where("space_id", "=", space.id);
    const all = await q.orderBy("position").orderBy("id").execute();
    for (const [name, raw] of entries) {
      const key = name.trim();
      const matches = all.filter((f) => f.id === key || f.name.toLowerCase() === key.toLowerCase());
      const live = matches.filter((f) => !f.archived_at);
      if (!live.length) {
        if (matches.length) throw invalid(`Field "${matches[0]!.name}" is archived.`, "Restore it with update_field (archived: false) to filter on it.");
        const hint = space
          ? fieldsHint(all, space.key)
          : `Known fields: ${[...new Set(all.filter((f) => !f.archived_at).map((f) => f.name))].join(", ") || "none"}. Pass \`space\` to see one space's fields with their types, or define one with create_field.`;
        throw invalid(`Unknown field "${name}"${space ? ` in ${space.key}` : ""}.`, hint);
      }
      const rawValues = Array.isArray(raw) ? raw : [raw];
      const group: { field_id: string; values: string[] }[] = [];
      let firstError: unknown = null;
      for (const f of live) {
        try {
          const values = [...new Set(rawValues.map((v) => normalizeFieldValue(f, v)).filter((v): v is string => v !== null))];
          if (values.length) group.push({ field_id: f.id, values });
        } catch (e) {
          firstError ??= e;
        }
      }
      if (!group.length) {
        if (firstError) throw firstError;
        throw invalid(`Empty filter value for field "${name}".`, "Pass a value, or an array of values to match any of.");
      }
      groups.push(group);
    }
    return groups;
  }

  // -------------------------------------------------------------------------
  // Activity
  // -------------------------------------------------------------------------

  async getActivity(input: GetActivityInput): Promise<{ entries: ActivityDTO[]; cursor: string | null }> {
    const db = this.db;
    let q = db
      .selectFrom("activity as ac")
      .leftJoin("tasks as t", "t.id", "ac.task_id")
      .leftJoin("spaces as s", "s.id", "ac.space_id")
      .select(["ac.id", "ac.actor_id", "ac.via", "ac.action", "ac.summary", "ac.changes", "ac.created_at", "s.key as space_key", "t.number as task_number"]);
    if (input.task) q = q.where("ac.task_id", "=", (await this.resolveTaskRow(db, input.task)).id);
    if (input.space) q = q.where("ac.space_id", "=", (await this.resolveSpace(db, input.space)).id);
    if (input.actor) q = q.where("ac.actor_id", "=", this.actorRef(input.actor));
    const limit = input.limit ?? 50;
    let rows;
    if (input.since) {
      const since = input.since.trim();
      q = since.startsWith("act_") ? q.where("ac.id", ">", since) : q.where("ac.created_at", ">", normalizeDate(since, "since")!);
      rows = await q.orderBy("ac.id").limit(limit).execute();
    } else {
      rows = (await q.orderBy("ac.id", "desc").limit(limit).execute()).reverse();
    }
    const entries = rows.map(
      (r): ActivityDTO => ({
        id: r.id,
        task_ref: r.task_number != null && r.space_key ? `${r.space_key}-${r.task_number}` : null,
        space: r.space_key ?? null,
        actor: r.actor_id,
        via: r.via,
        action: r.action,
        summary: r.summary,
        changes: parseJson(r.changes),
        created_at: r.created_at,
      }),
    );
    return { entries, cursor: entries.at(-1)?.id ?? input.since ?? null };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private taskQuery(db: Db) {
    return db
      .selectFrom("tasks as t")
      .innerJoin("spaces as s", "s.id", "t.space_id")
      .innerJoin("lists as l", "l.id", "t.list_id")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .leftJoin("tasks as p", "p.id", "t.parent_id")
      .selectAll("t")
      .select(["s.key as space_key", "l.name as list_name", "st.name as status_name", "st.category as status_category", "p.number as parent_number"]);
  }

  private async hydrate(db: Db, rows: TaskRow[]): Promise<TaskSummary[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const assignees = new Map<string, string[]>();
    const tags = new Map<string, string[]>();
    const subs = new Map<string, { open: number; total: number }>();
    const blocked = new Set<string>();
    const checklists = new Map<string, ChecklistProgress>();
    const fieldValues = new Map<string, Record<string, FieldValue>>();
    for (const part of chunk(ids)) {
      const counts = await db
        .selectFrom("checklist_items")
        .select(["task_id", (eb) => eb.fn.sum<number>("checked").as("done"), (eb) => eb.fn.countAll<number>().as("total")])
        .where("task_id", "in", part)
        .groupBy("task_id")
        .execute();
      for (const c of counts) checklists.set(c.task_id, { done: Number(c.done ?? 0), total: Number(c.total) });
      const values = await db
        .selectFrom("task_field_values as fv")
        .innerJoin("custom_fields as f", "f.id", "fv.field_id")
        .select(["fv.task_id", "fv.value", "f.name", "f.type"])
        .where("fv.task_id", "in", part)
        .where("f.archived_at", "is", null)
        .orderBy("f.position")
        .orderBy("f.id")
        .execute();
      for (const v of values) fieldValues.set(v.task_id, { ...fieldValues.get(v.task_id), [v.name]: fieldValueOut(v.type, v.value) });
      for (const a of await db.selectFrom("task_assignees").select(["task_id", "actor_id"]).where("task_id", "in", part).orderBy("assigned_at").execute()) {
        assignees.set(a.task_id, [...(assignees.get(a.task_id) ?? []), a.actor_id]);
      }
      for (const t of await db.selectFrom("task_tags").select(["task_id", "tag"]).where("task_id", "in", part).orderBy("tag").execute()) {
        tags.set(t.task_id, [...(tags.get(t.task_id) ?? []), t.tag]);
      }
      const children = await db
        .selectFrom("tasks as c")
        .innerJoin("statuses as st", "st.id", "c.status_id")
        .select(["c.parent_id", "st.category"])
        .where("c.parent_id", "in", part)
        .where("c.archived_at", "is", null)
        .execute();
      for (const c of children) {
        const s = subs.get(c.parent_id!) ?? { open: 0, total: 0 };
        s.total++;
        if (!isClosed(c.category)) s.open++;
        subs.set(c.parent_id!, s);
      }
    }

    // A task is blocked if it, or any ancestor, depends on an open task: subtasks of a blocked
    // parent can't start either.
    const parentOf = new Map<string, string>();
    for (const r of rows) if (r.parent_id) parentOf.set(r.id, r.parent_id);
    let frontier = [...new Set(parentOf.values())].filter((p) => !parentOf.has(p));
    while (frontier.length) {
      const next: string[] = [];
      for (const part of chunk(frontier)) {
        for (const p of await db.selectFrom("tasks").select(["id", "parent_id"]).where("id", "in", part).execute()) {
          if (p.parent_id && !parentOf.has(p.id)) {
            parentOf.set(p.id, p.parent_id);
            next.push(p.parent_id);
          }
        }
      }
      frontier = [...new Set(next)].filter((p) => !parentOf.has(p));
    }
    const lineage = [...new Set([...ids, ...parentOf.values()])];
    const directlyBlocked = new Set<string>();
    for (const part of chunk(lineage)) {
      const blockers = await db
        .selectFrom("task_dependencies as d")
        .innerJoin("tasks as dt", "dt.id", "d.depends_on_id")
        .innerJoin("statuses as st", "st.id", "dt.status_id")
        .select("d.task_id")
        .where("d.task_id", "in", part)
        .where("st.category", "not in", [...CLOSED_CATEGORIES])
        .where("dt.archived_at", "is", null)
        .execute();
      for (const b of blockers) directlyBlocked.add(b.task_id);
    }
    for (const id of ids) {
      for (let cur: string | undefined = id, depth = 0; cur && depth < 50; cur = parentOf.get(cur), depth++) {
        if (directlyBlocked.has(cur)) {
          blocked.add(id);
          break;
        }
      }
    }
    const at = now();
    return rows.map((r) => ({
      ref: refOf(r),
      id: r.id,
      title: r.title,
      space: r.space_key,
      list: r.list_name,
      list_id: r.list_id,
      status: r.status_name,
      status_category: r.status_category as StatusCategory,
      priority: intToPriority(r.priority),
      assignees: assignees.get(r.id) ?? [],
      tags: tags.get(r.id) ?? [],
      due_at: r.due_at,
      parent_ref: r.parent_number != null ? `${r.space_key}-${r.parent_number}` : null,
      subtasks_open: subs.get(r.id)?.open ?? 0,
      subtasks_total: subs.get(r.id)?.total ?? 0,
      blocked: blocked.has(r.id),
      lease_owner: activeLease(r, at)?.owner ?? null,
      position: r.position,
      updated_at: r.updated_at,
      ...(checklists.has(r.id) ? { checklist: checklists.get(r.id)! } : {}),
      ...(fieldValues.has(r.id) ? { fields: fieldValues.get(r.id) } : {}),
    }));
  }

  private async spaceDto(db: Db, s: SpacesTable): Promise<SpaceDTO> {
    const statuses = await this.statusesFor(db, s.id);
    const lists = await db.selectFrom("lists").selectAll().where("space_id", "=", s.id).where("archived_at", "is", null).orderBy("position").execute();
    const open = await db
      .selectFrom("tasks as t")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .select(["t.list_id", (eb) => eb.fn.countAll().as("n")])
      .where("t.space_id", "=", s.id)
      .where("t.archived_at", "is", null)
      .where("st.category", "not in", [...CLOSED_CATEGORIES])
      .groupBy("t.list_id")
      .execute();
    return {
      id: s.id,
      key: s.key,
      name: s.name,
      description: s.description,
      ...(s.archived_at ? { archived: true } : {}),
      statuses: statuses.map((st): StatusDTO => ({ id: st.id, name: st.name, category: st.category as StatusCategory, color: st.color, position: st.position, description: st.description })),
      lists: lists.map((l) => ({
        id: l.id,
        space: s.key,
        name: l.name,
        description: l.description,
        open_tasks: Number(open.find((o) => o.list_id === l.id)?.n ?? 0),
      })),
      fields: (await this.fieldsFor(db, s.id)).map((f) => fieldDto(f, s.key)),
    };
  }

  private async resolveSpace(db: Db, ref: string): Promise<SpacesTable> {
    const r = ref.trim();
    const row =
      (await db.selectFrom("spaces").selectAll().where((eb) => eb.or([eb("id", "=", r), eb("key", "=", r.toUpperCase())])).executeTakeFirst()) ??
      (await db.selectFrom("spaces").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", r.toLowerCase())).executeTakeFirst());
    if (row) return row;
    const keys = (await db.selectFrom("spaces").select("key").where("archived_at", "is", null).execute()).map((s) => s.key);
    throw notFound(`Space "${r}"`, keys.length ? `Known spaces: ${keys.join(", ")}.` : "No spaces exist yet; create one with create_space.");
  }

  private async requireSpace(db: Db, ref?: string): Promise<SpacesTable> {
    if (ref) return this.resolveSpace(db, ref);
    const all = await db.selectFrom("spaces").selectAll().where("archived_at", "is", null).execute();
    if (all.length === 1) return all[0]!;
    if (!all.length) throw invalid("No spaces exist yet.", "Create one with create_space first.");
    throw invalid("Specify `space`.", `Known spaces: ${all.map((s) => s.key).join(", ")}.`);
  }

  private spaceById(db: Db, id: string) {
    return db.selectFrom("spaces").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  }

  private listById(db: Db, id: string) {
    return db.selectFrom("lists").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  }

  private async resolveList(db: Db, space: SpacesTable | null, ref: string): Promise<ListsTable> {
    let r = ref.trim();
    const byId = await db.selectFrom("lists").selectAll().where("id", "=", r).executeTakeFirst();
    if (byId) return byId;
    if (!space && r.includes("/")) {
      const [key, ...rest] = r.split("/");
      space = await this.resolveSpace(db, key!);
      r = rest.join("/").trim();
    }
    let q = db.selectFrom("lists").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", r.toLowerCase()));
    if (space) q = q.where("space_id", "=", space.id);
    const matches = await q.execute();
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      throw new TaskerError("AMBIGUOUS", `Several lists are named "${r}".`, "Pass `space` too, use \"KEY/List name\", or pass the list id.");
    }
    const options = space
      ? (await db.selectFrom("lists").select(["id", "name"]).where("space_id", "=", space.id).where("archived_at", "is", null).execute()).map((l) => `${l.name} (${l.id})`)
      : [];
    throw notFound(`List "${r}"${space ? ` in ${space.key}` : ""}`, options.length ? `Lists: ${options.join(", ")}.` : "Use get_overview to see lists.");
  }

  private async defaultList(db: Db, space: SpacesTable): Promise<ListsTable> {
    const first = await db.selectFrom("lists").selectAll().where("space_id", "=", space.id).where("archived_at", "is", null).orderBy("position").executeTakeFirst();
    if (first) return first;
    const ts = now();
    const row: ListsTable = { id: newId("lst"), space_id: space.id, name: "General", description: null, position: 0, created_at: ts, updated_at: ts, archived_at: null };
    await db.insertInto("lists").values(row).execute();
    return row;
  }

  private statusesFor(db: Db, spaceId: string): Promise<StatusesTable[]> {
    return db.selectFrom("statuses").selectAll().where("space_id", "=", spaceId).orderBy("position").execute();
  }

  private resolveStatus(statuses: StatusesTable[], input: string, spaceKey: string): StatusesTable {
    const v = input.trim().toLowerCase();
    const found =
      statuses.find((s) => s.name.toLowerCase() === v) ??
      statuses.find((s) => s.category === v.replace(/[\s-]+/g, "_")) ??
      (v === "closed" || v === "complete" || v === "completed" ? statuses.find((s) => s.category === "done") : undefined);
    if (found) return found;
    throw invalid(
      `Unknown status "${input}" in ${spaceKey}.`,
      `Valid statuses: ${statuses.map((s) => `"${s.name}" (${s.category})`).join(", ")}. You can also pass a category name.`,
    );
  }

  private async resolveTaskRow(db: Db, ref: string): Promise<TaskRow> {
    const r = ref.trim();
    let q = this.taskQuery(db);
    if (r.startsWith("tsk_")) {
      q = q.where("t.id", "=", r);
    } else {
      const m = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(r);
      if (!m) throw invalid(`"${r}" is not a task reference.`, 'Use a ref like "WEB-12" or a task id like "tsk_...".');
      q = q.where("s.key", "=", m[1]!.toUpperCase()).where("t.number", "=", Number(m[2]));
    }
    const row = (await q.executeTakeFirst()) as TaskRow | undefined;
    if (!row) throw notFound(`Task "${r}"`, "Use query_tasks to search for tasks.");
    return row;
  }

  private async nextNumber(db: Db, spaceId: string): Promise<number> {
    const res = await db
      .updateTable("spaces")
      .set((eb) => ({ next_task_number: eb("next_task_number", "+", 1) }))
      .where("id", "=", spaceId)
      .returning("next_task_number")
      .executeTakeFirstOrThrow();
    return Number(res.next_task_number) - 1;
  }

  private async descendantIds(db: Db, id: string): Promise<string[]> {
    const out: string[] = [];
    let frontier = [id];
    while (frontier.length) {
      const kids = (await db.selectFrom("tasks").select("id").where("parent_id", "in", frontier).execute()).map((k) => k.id);
      out.push(...kids);
      frontier = kids;
    }
    return out;
  }

  /** Does `from` depend (directly or indirectly) on `target`? */
  private async dependsTransitively(db: Db, from: string, target: string): Promise<boolean> {
    const seen = new Set<string>();
    let frontier = [from];
    while (frontier.length) {
      const next = (await db.selectFrom("task_dependencies").select("depends_on_id").where("task_id", "in", frontier).execute()).map((d) => d.depends_on_id);
      if (next.includes(target)) return true;
      frontier = next.filter((n) => !seen.has(n));
      frontier.forEach((n) => seen.add(n));
    }
    return false;
  }

  private actorRef(raw: string): string {
    return raw.trim().toLowerCase() === "me" ? this.actor.id : normalizeActorId(raw);
  }

  private async ensureActor(db: Db, id: string) {
    const exists = await db.selectFrom("actors").select("id").where("id", "=", id).executeTakeFirst();
    if (!exists) {
      await db.insertInto("actors").values({ id, kind: "human", display_name: null, description: null, created_at: now(), last_seen_at: null }).execute();
    }
  }

  private async insertComment(db: Db, row: TaskRow, body: string, kind: CommentKind): Promise<CommentDTO> {
    const ts = now();
    const id = newId("cmt");
    await db.insertInto("comments").values({ id, task_id: row.id, author_id: this.actor.id, kind, body, via: this.via, created_at: ts, updated_at: ts }).execute();
    await db.updateTable("tasks").set({ updated_at: ts }).where("id", "=", row.id).execute();
    const preview = body.replace(/\s+/g, " ").trim();
    await this.log(db, {
      task_id: row.id,
      space_id: row.space_id,
      action: "commented",
      summary: `${this.who} ${kind === "comment" ? "commented" : `posted a ${kind} note`} on ${refOf(row)}: ${preview.length > 100 ? `${preview.slice(0, 97)}...` : preview}`,
    });
    return { id, task_ref: refOf(row), author: this.actor.id, author_kind: this.actor.kind, via: this.via, kind, body, created_at: ts };
  }

  private async log(
    db: Db,
    entry: { task_id?: string; space_id?: string; action: string; summary: string; changes?: Record<string, [unknown, unknown]> },
  ) {
    await db
      .insertInto("activity")
      .values({
        id: newId("act"),
        task_id: entry.task_id ?? null,
        space_id: entry.space_id ?? null,
        actor_id: this.actor.id,
        via: this.via,
        action: entry.action,
        summary: entry.summary,
        changes: entry.changes ? JSON.stringify(entry.changes) : null,
        created_at: now(),
      })
      .execute();
  }

  private async deriveKey(db: Db, name: string): Promise<string> {
    const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    let base = words.length > 1 ? words.map((w) => w[0]).join("").slice(0, 4) : (words[0] ?? "TSK").slice(0, 3);
    if (!/^[A-Z]/.test(base)) base = `T${base}`;
    if (base.length < 2) base = `${base}X`;
    for (let i = 0; i < 100; i++) {
      const key = i === 0 ? base : `${base}${i + 1}`;
      const clash = await db.selectFrom("spaces").select("id").where("key", "=", key).executeTakeFirst();
      if (!clash) return key;
    }
    throw invalid("Could not derive a unique space key.", "Pass `key` explicitly.");
  }
}

function playbookName(raw: string): PlaybookName {
  const n = raw.trim().toLowerCase();
  if ((PLAYBOOK_NAMES as string[]).includes(n)) return n as PlaybookName;
  throw invalid(`Unknown playbook "${raw}".`, `Valid playbooks: ${PLAYBOOK_NAMES.join(", ")}.`);
}

function hashToken(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function toActor(a: OpenOptions["actor"]): Actor {
  return { id: normalizeActorId(a.id), kind: a.kind ?? "human", display_name: a.display_name ?? null };
}

function defaultStatus(statuses: StatusesTable[]): StatusesTable {
  return statuses.find((s) => s.category === "todo") ?? statuses.find((s) => !isClosed(s.category)) ?? statuses[0]!;
}

// Checklists (TASKER-13)
function progressOf(items: { checked: number }[]): ChecklistProgress {
  return { done: items.filter((i) => Number(i.checked) === 1).length, total: items.length };
}

const clip = (t: string) => (t.length > 60 ? `${t.slice(0, 57)}...` : t);

/** Find a checklist item by 1-based index, id, or exact text (case-insensitive when unambiguous). */
function resolveChecklistItem(items: ChecklistItemsTable[], ref: string | number, taskRef: string): ChecklistItemsTable {
  const fail = (message: string, code: "NOT_FOUND" | "AMBIGUOUS" = "NOT_FOUND") =>
    new TaskerError(
      code,
      message,
      items.length
        ? `Refer to an item by its index, exact text or id. ${taskRef} has: ${items.map((it, i) => `${i + 1}. "${clip(it.text)}"${Number(it.checked) === 1 ? " [x]" : ""}`).join(", ")}.`
        : `${taskRef} has no checklist items yet; add some with edit_checklist (add).`,
    );
  const byIndex = (n: number) => {
    const it = items[n - 1];
    if (!it) throw fail(`${taskRef} has no checklist item ${n}${items.length ? ` (it has ${items.length})` : ""}.`);
    return it;
  };
  if (typeof ref === "number") return byIndex(ref);
  const r = ref.trim();
  if (r.startsWith("chk_")) {
    const it = items.find((i) => i.id === r);
    if (!it) throw fail(`Checklist item ${r} is not on ${taskRef}.`);
    return it;
  }
  for (const match of [items.filter((i) => i.text === r), items.filter((i) => i.text.toLowerCase() === r.toLowerCase())]) {
    if (match.length === 1) return match[0]!;
    if (match.length > 1) throw fail(`Several checklist items on ${taskRef} read "${r}"; use its index or id instead.`, "AMBIGUOUS");
  }
  if (/^\d+$/.test(r)) return byIndex(Number(r));
  throw fail(`No checklist item "${r}" on ${taskRef}.`);
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function describeChanges(changes: Record<string, [unknown, unknown]>): string {
  const fmt = (v: unknown) => (v === null || v === undefined || v === "" ? "none" : Array.isArray(v) ? `[${v.join(", ")}]` : typeof v === "object" ? "{...}" : String(v));
  return Object.entries(changes)
    .map(([k, [a, b]]) => (k === "description" || k === "metadata" ? `${k} edited` : `${k} ${fmt(a)} → ${fmt(b)}`))
    .join("; ");
}

// Saved views (TASKER-6) helpers

function viewName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw invalid("View name is empty.", 'Give the view a short name, e.g. "Needs review".');
  if (name.length > 80) throw invalid("View name is too long (max 80 characters).", "Use a shorter name.");
  if (name.includes("/")) throw invalid(`View name "${name}" contains "/".`, 'Leave out "/": it separates the space key from the name in "KEY/name" references.');
  return name;
}

/** Drop empty values so stored filters only hold what actually narrows the query. */
function compactViewFilters(f: ViewFilters): ViewFilters {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === "string" && !v.trim()) continue;
    if (Array.isArray(v) && !v.length) continue;
    out[k] = typeof v === "string" ? v.trim() : v;
  }
  return out as ViewFilters;
}

/** Stored filters, re-validated so an outdated or hand-edited row can't break queries. */
function storedViewFilters(text: string): ViewFilters {
  const parsed = viewFilters.safeParse(parseJson(text) ?? {});
  return parsed.success ? compactViewFilters(parsed.data) : {};
}

function viewDto(r: SavedViewsTable & { space_key: string | null }): ViewDTO {
  return {
    id: r.id,
    name: r.name,
    space: r.scope === INSTANCE_SCOPE ? null : (r.space_key ?? null),
    filters: storedViewFilters(r.filters),
    position: Number(r.position),
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function describeViewFilters(f: ViewFilters): string {
  const parts = Object.entries(f).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  return parts.length ? parts.join("; ") : "no filters";
}

// ---------------------------------------------------------------------------
// Custom fields (TASKER-14)
// ---------------------------------------------------------------------------

function fieldDto(f: CustomFieldsTable, spaceKey: string): FieldDTO {
  return {
    id: f.id,
    space: spaceKey,
    name: f.name,
    type: f.type as FieldType,
    options: parseJson<string[]>(f.options),
    description: f.description,
    position: f.position,
    archived: f.archived_at !== null,
  };
}

function fieldValueOut(type: string, value: string): FieldValue {
  return type === "number" ? Number(value) : value;
}

function describeField(f: CustomFieldsTable): string {
  const options = f.type === "select" ? `: ${(parseJson<string[]>(f.options) ?? []).join(" | ")}` : "";
  return `${f.name} (${f.type}${options})`;
}

function fieldsHint(all: CustomFieldsTable[], spaceKey: string): string {
  const live = all.filter((f) => !f.archived_at);
  return live.length
    ? `Fields in ${spaceKey}: ${live.map(describeField).join(", ")}. Define new ones with create_field.`
    : `${spaceKey} has no custom fields yet; define one with create_field.`;
}

function cleanOptions(options: string[]): string[] {
  const out: string[] = [];
  for (const raw of options) {
    const o = raw.trim();
    if (!o) throw invalid("Select options can't be empty.", "Remove the empty option.");
    if (out.some((x) => x.toLowerCase() === o.toLowerCase())) throw invalid(`Duplicate select option "${o}".`, "Options must be unique (case-insensitive).");
    out.push(o);
  }
  return out;
}

const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validate a raw value for a field and return its stored text form, or null to clear it. */
function normalizeFieldValue(f: CustomFieldsTable, raw: string | number): string | null {
  switch (f.type) {
    case "number": {
      const n = typeof raw === "number" ? raw : NUMBER_RE.test(raw.trim()) ? Number(raw.trim()) : NaN;
      if (!Number.isFinite(n)) throw invalid(`"${raw}" is not a number (field "${f.name}").`, "Pass a number such as 3 or 2.5, or null to clear it.");
      return String(n); // canonical: "3", "2.5", "1e+21"; String(-0) is "0"
    }
    case "date": {
      const s = String(raw).trim();
      const hint = 'Use "YYYY-MM-DD" (e.g. "2026-11-20") or a full ISO datetime (e.g. "2026-11-20T17:00:00Z"), or null to clear it.';
      const m = DATE_RE.exec(s);
      if (m) {
        const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
        const date = new Date(Date.UTC(y, mo - 1, d));
        if (date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d) return s;
      } else if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T/.test(s)) {
        const date = new Date(s);
        if (!Number.isNaN(date.getTime())) return date.toISOString();
      }
      throw invalid(`"${raw}" is not a valid date (field "${f.name}").`, hint);
    }
    case "select": {
      const s = String(raw).trim();
      const options = parseJson<string[]>(f.options) ?? [];
      const match = options.find((o) => o.toLowerCase() === s.toLowerCase());
      if (!match) {
        throw invalid(`"${raw}" is not an option of "${f.name}".`, `Valid options: ${options.map((o) => `"${o}"`).join(", ")}. Add new ones with update_field (options).`);
      }
      return match;
    }
    default: {
      const s = String(raw).trim();
      if (s.length > 2000) throw invalid(`Value for "${f.name}" is too long (max 2000 characters).`, "Put long text in the description instead.");
      return s || null;
    }
  }
}
