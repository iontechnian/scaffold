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
  ) {}

  /** Record the calling actor as active. */
  registerSelf(): Promise<void> {
    return this.actors.touch(this.db, this.scope.actor);
  }

  listActors(): Promise<ActorDTO[]> {
    return this.actors.list(this.db);
  }

  /**
   * Create or update an agent persona. Idempotent; refuses to turn a human into an agent. A human
   * caller owns the personas it creates, unless `shared` (the personas built-in prompts ensure, which
   * everyone uses); an agent's are shared. Members may update only shared personas and their own;
   * the owner never changes here (decisions.md D48).
   */
  async registerAgent(input: RegisterAgentInput, opts: { shared?: boolean } = {}): Promise<ActorDTO> {
    const id = normalizeActorId(input.id);
    const existing = await this.db.selectFrom("actors").selectAll().where("id", "=", id).executeTakeFirst();
    if (existing && existing.kind !== "agent" && existing.last_seen_at !== null) {
      throw new ScaffoldError("CONFLICT", `"${id}" is already a ${existing.kind}.`, "Choose a different id for the agent.");
    }
    if (existing?.owner_id && existing.owner_id !== this.caller && this.scope.role !== "admin") {
      throw new ScaffoldError("FORBIDDEN", `Agent persona "${id}" belongs to ${existing.owner_id}; only its owner or an admin can change it.`, `Register your own persona under another id, or ask ${existing.owner_id} or an admin to change it.`);
    }
    const ts = this.clock.now();
    if (existing) {
      await this.db
        .updateTable("actors")
        .set({ kind: "agent", display_name: input.display_name.trim(), description: input.description ?? existing.description })
        .where("id", "=", id)
        .execute();
    } else {
      const owner = !opts.shared && !this.scope.via && this.scope.actor.kind === "human" ? this.scope.actor.id : null;
      await this.db
        .insertInto("actors")
        .values({ id, kind: "agent", display_name: input.display_name.trim(), description: input.description ?? null, created_at: ts, last_seen_at: null, owner_id: owner })
        .execute();
    }
    await this.activity.log(this.db, { action: existing ? "agent_updated" : "agent_registered", summary: `${this.scope.who} ${existing ? "updated" : "registered"} agent ${input.display_name.trim()} (${id})` });
    return (await this.listActors()).find((a) => a.id === id)!;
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
    if (row.owner_id && row.owner_id !== this.caller && this.scope.role !== "admin") {
      const usable = (await this.db.selectFrom("actors").select("id").where("kind", "=", "agent").where((eb) => eb.or([eb("owner_id", "is", null), eb("owner_id", "=", this.caller)])).orderBy("id").execute()).map((a) => a.id);
      throw new ScaffoldError(
        "FORBIDDEN",
        `Agent persona "${id}" belongs to ${row.owner_id}; members can act only as shared personas and their own.`,
        `Use one of yours or a shared one (${usable.join(", ") || "none"}), register your own with register_agent, or ask ${row.owner_id} or an admin.`,
      );
    }
    await this.db.updateTable("actors").set({ last_seen_at: this.clock.now() }).where("id", "=", id).execute();
    return { id, kind: "agent", display_name: row.display_name };
  }
}
