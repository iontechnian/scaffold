import type { Clock } from "../../shared/clock.js";
import { ScaffoldError } from "../../shared/errors.js";
import type { Db } from "../../shared/db.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { normalizeActorId } from "./actor-id.js";
import type { ActorScope } from "./actor-scope.js";
import type { Actor, ActorDTO } from "./actor.dto.js";
import type { ActorRepository } from "./actor.repository.js";
import type { RegisterAgentInput } from "./actor.shapes.js";

export class ActorService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly actors: ActorRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly sharedPersonas: ReadonlySet<string> = new Set(),
  ) {}

  /** Record the calling actor as active. */
  registerSelf(): Promise<void> {
    return this.actors.touch(this.db, this.scope.actor);
  }

  listActors(): Promise<ActorDTO[]> {
    return this.actors.list(this.db);
  }

  /**
   * Create or update an agent persona; refuses to turn a human who has been seen into an agent, and
   * lets only admins convert a human that an access token belongs to. A persona belongs to the
   * connection that registers it (the real caller, human or agent), unless it is shared: one of the
   * modules' `sharedPersonas` (the built-in prompts' `planner` and `reviewer`), or registered with
   * `shared`. Members may update only shared personas and their own; an existing persona's owner never
   * changes here (decisions.md D48).
   */
  async registerAgent(input: RegisterAgentInput, opts: { shared?: boolean } = {}): Promise<ActorDTO> {
    const id = normalizeActorId(input.id);
    const existing = await this.db.selectFrom("actors").selectAll().where("id", "=", id).executeTakeFirst();
    const converting = existing !== undefined && existing.kind !== "agent";
    if (converting && existing.last_seen_at !== null) {
      throw new ScaffoldError("CONFLICT", `"${id}" is already a ${existing.kind}.`, "Choose a different id for the agent.");
    }
    if (converting && this.scope.role !== "admin" && (await this.db.selectFrom("api_tokens").select("id").where("actor_id", "=", id).executeTakeFirst())) {
      throw new ScaffoldError("FORBIDDEN", `"${id}" is a ${existing.kind} with an access token; only an admin can turn it into an agent persona.`, "Choose a different id for the agent, or ask an admin.");
    }
    const owner = existing && !converting ? this.ownerOf(existing) : this.isShared(id) || opts.shared ? null : this.caller;
    if (owner && owner !== this.caller && this.scope.role !== "admin") {
      throw new ScaffoldError("FORBIDDEN", `Agent persona "${id}" belongs to ${owner}; only its owner or an admin can change it.`, `Register your own persona under another id, or ask ${owner} or an admin to change it.`);
    }
    const ts = this.clock.now();
    const display_name = input.display_name.trim();
    if (existing) {
      await this.db
        .updateTable("actors")
        .set({ kind: "agent", display_name, description: input.description ?? existing.description, ...(converting ? { owner_id: owner } : {}) })
        .where("id", "=", id)
        .execute();
    } else {
      await this.db
        .insertInto("actors")
        .values({ id, kind: "agent", display_name, description: input.description ?? null, created_at: ts, last_seen_at: null, owner_id: owner })
        .execute();
    }
    const verb = existing ? "updated" : "registered";
    await this.activity.log(this.db, {
      action: existing ? "agent_updated" : "agent_registered",
      summary: `${this.scope.who} ${verb} agent ${display_name} (${id}), ${owner ? `owned by ${owner}` : "shared"}`,
      ...(existing && !converting ? {} : { changes: { owner: [null, owner] } }),
    });
    return (await this.listActors()).find((a) => a.id === id)!;
  }

  /** The modules' shared personas never have an owner, whatever an older row recorded. */
  private isShared(id: string): boolean {
    return this.sharedPersonas.has(id);
  }

  private ownerOf(row: { id: string; owner_id: string | null }): string | null {
    return this.isShared(row.id) ? null : row.owner_id;
  }

  /** The real connection's actor id: the caller, or the one behind a persona. */
  private get caller(): string {
    return this.scope.via ?? this.scope.actor.id;
  }

  /**
   * The persona to act as, or null to keep acting as the caller (no persona, or the caller's own id).
   * Only agents can be impersonated, never humans, so an agent can't post as the user. Members may
   * act only as shared personas and their own; admins as any (decisions.md D48).
   */
  async resolvePersona(personaId: string | undefined | null): Promise<Actor | null> {
    if (!personaId?.trim()) return null;
    const id = normalizeActorId(personaId);
    if (id === this.scope.actor.id) return null;
    const row = await this.db.selectFrom("actors").selectAll().where("id", "=", id).executeTakeFirst();
    if (!row || row.kind !== "agent") {
      const agents = (await this.db.selectFrom("actors").select("id").where("kind", "=", "agent").orderBy("id").execute()).map((a) => a.id);
      throw new ScaffoldError(
        row ? "VALIDATION" : "NOT_FOUND",
        row ? `"${id}" is a ${row.kind}, not an agent; only agent personas can be acted as.` : `No agent persona "${id}".`,
        `Register it first with register_agent. Known agents: ${agents.join(", ") || "none"}.`,
      );
    }
    const owner = this.ownerOf(row);
    if (owner && owner !== this.caller && this.scope.role !== "admin") {
      const agents = await this.db.selectFrom("actors").select(["id", "owner_id"]).where("kind", "=", "agent").orderBy("id").execute();
      const usable = agents.filter((a) => [null, this.caller].includes(this.ownerOf(a))).map((a) => a.id);
      throw new ScaffoldError(
        "FORBIDDEN",
        `Agent persona "${id}" belongs to ${owner}; members can act only as shared personas and their own.`,
        `Use one of yours or a shared one (${usable.join(", ") || "none"}), register your own with register_agent from this connection, or ask ${owner} or an admin.`,
      );
    }
    await this.db.updateTable("actors").set({ last_seen_at: this.clock.now() }).where("id", "=", id).execute();
    return { id, kind: "agent", display_name: row.display_name };
  }
}
