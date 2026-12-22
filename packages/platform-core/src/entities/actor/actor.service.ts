import type { Clock } from "../../shared/clock.js";
import { ScaffoldError } from "../../shared/errors.js";
import { conflictOnDuplicate } from "../../shared/unique-violation.js";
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
   * Create or update an agent persona; refuses to turn a human who has been seen, or a user (one with
   * a password), into an agent, and lets only admins convert a human that an access token belongs to. A persona belongs to the human
   * the registering connection works for (the real caller, or the human its agent token was created
   * for), unless it is shared: one of the modules' `sharedPersonas` (the built-in prompts' `planner`
   * and `reviewer`), or registered with `shared`. Members may update only shared personas and their
   * own (their human's); an existing persona's owner never changes here (decisions.md D48).
   */
  async registerAgent(input: RegisterAgentInput, opts: { shared?: boolean } = {}): Promise<ActorDTO> {
    const id = normalizeActorId(input.id);
    const existing = await this.db.selectFrom("actors").selectAll().where("id", "=", id).executeTakeFirst();
    const converting = existing !== undefined && existing.kind !== "agent";
    if (converting && existing.last_seen_at !== null) {
      throw new ScaffoldError("CONFLICT", `"${id}" is already a ${existing.kind}.`, "Choose a different id for the agent.");
    }
    // A user (a human with a password, decisions.md D87) stays human even before their first sign-in,
    // so nobody can take their id as a persona between `user create` and that sign-in.
    if (converting && (await this.db.selectFrom("user_credentials").select("actor_id").where("actor_id", "=", id).executeTakeFirst())) {
      throw new ScaffoldError("CONFLICT", `"${id}" is a user who signs in with a password; a user can't become an agent persona.`, "Choose a different id for the agent.");
    }
    const withToken = converting && (await this.actors.holdsToken(this.db, id));
    if (withToken && this.scope.role !== "admin") {
      throw new ScaffoldError("FORBIDDEN", `"${id}" is a ${existing.kind} with an access token; only an admin can turn it into an agent persona.`, "Choose a different id for the agent, or ask an admin.");
    }
    const me = await this.actors.principalOf(this.db, this.caller);
    // An actor with an access token works for a human only through `--for` (decisions.md D48 (5)),
    // so turning one into a persona gives it no owner; it then belongs to itself (`ownerOf`).
    const owner = existing && !converting ? await this.actors.ownerOf(this.db, existing) : this.actors.isShared(id) || opts.shared || withToken ? null : me;
    if (owner && this.scope.role !== "admin" && (await this.actors.principalOf(this.db, owner)) !== me) {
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
      // A concurrent registration (or first request) of the same id can insert it first (PLAT-13).
      await conflictOnDuplicate(
        this.db
          .insertInto("actors")
          .values({ id, kind: "agent", display_name, description: input.description ?? null, created_at: ts, last_seen_at: null, owner_id: owner })
          .execute(),
        () => new ScaffoldError("CONFLICT", `"${id}" was just created by another call.`, "Call register_agent again: it updates the persona if it is yours, or says whose it is."),
        "actors_pkey",
      );
    }
    const verb = existing ? "updated" : "registered";
    await this.activity.log(this.db, {
      action: existing ? "agent_updated" : "agent_registered",
      summary: `${this.scope.who} ${verb} agent ${display_name} (${id}), ${owner ? `owned by ${owner}` : "shared"}`,
      ...(existing && !converting ? {} : { changes: { owner: [null, owner] } }),
    });
    return (await this.listActors()).find((a) => a.id === id)!;
  }

  /**
   * The human the real connection works for, when it is an agent whose token was created for one
   * (decisions.md D48 (5)); null otherwise. Always a human.
   */
  callerWorksFor(): Promise<string | null> {
    return this.actors.worksFor(this.db, this.caller);
  }

  /** The real connection's actor id: the caller, or the one behind a persona. */
  private get caller(): string {
    return this.scope.via ?? this.scope.actor.id;
  }

  /**
   * The persona to act as, or null to keep acting as the caller (no persona, or the caller's own id).
   * Only agents can be impersonated, never humans, so an agent can't post as the user. Members may
   * act only as shared personas and their own, where an agent working for a human (its token was
   * created `--for` them) and that human share theirs; admins as any (decisions.md D48).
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
    const owner = await this.actors.ownerOf(this.db, row);
    const me = owner && this.scope.role !== "admin" ? await this.actors.principalOf(this.db, this.caller) : null;
    if (owner && me !== null && (await this.actors.principalOf(this.db, owner)) !== me) {
      const usable: string[] = [];
      const agents = await this.db.selectFrom("actors").select(["id", "owner_id"]).where("kind", "=", "agent").orderBy("id").execute();
      for (const a of agents) {
        const o = await this.actors.ownerOf(this.db, a);
        if (o === null || (await this.actors.principalOf(this.db, o)) === me) usable.push(a.id);
      }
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
