import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { ScaffoldError } from "../../shared/errors.js";
import { requireAdmin, requireOwnHuman } from "../../shared/permissions.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { normalizeActorId } from "../actor/actor-id.js";
import { ActorScope } from "../actor/actor-scope.js";
import type { Actor } from "../actor/actor.dto.js";
import { toRole } from "../actor/role.js";
import { dummyPasswordHash, verifyPassword } from "../user/password-hash.js";
import type { UserRepository } from "../user/user.repository.js";
import { hashSessionId, newSessionId, SESSION_RENEW_AFTER_MS, SESSION_TTL_MS } from "./session-secret.js";
import type { NewSession, SessionIdentity } from "./session.dto.js";
import type { SessionRepository } from "./session.repository.js";
import type { SignInInput } from "./session.shapes.js";

/**
 * Web sign-in (PLAT-16, docs/suite/instance.md §2, decisions.md D87 (2)): a username and password
 * open a session, kept in an httpOnly cookie by the server, that lasts 30 days from its last use.
 * `signIn` and `authenticate` don't depend on the scope (the server calls them on its base handle,
 * before anyone is signed in); `signIn` logs its entry as the user who signed in.
 */
export class SessionService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly sessions: SessionRepository,
    private readonly users: UserRepository,
    private readonly activity: ActivityLogger,
    /** An activity logger attributing entries to another scope: sign-in logs as the user, not the caller. */
    private readonly loggerFor: (scope: ActorScope) => ActivityLogger,
    private readonly clock: Clock,
  ) {}

  /**
   * Check a username and password and open a session. Null for an unknown user or a wrong password
   * (the same answer, taking about as long, so it doesn't tell which usernames exist); FORBIDDEN
   * for the right password of a disabled user. The returned `id` is the cookie's value and is never
   * stored or shown again.
   */
  async signIn(input: SignInInput, userAgent?: string | null): Promise<NewSession | null> {
    let id: string | null;
    try {
      id = normalizeActorId(input.username);
    } catch {
      id = null;
    }
    const found = id ? await this.users.credential(this.db, id) : null;
    // A credential only ever signs in as a human (`ActorService.registerAgent` refuses to convert a
    // user); an actor that is somehow no longer one counts as no user at all.
    const cred = found?.kind === "human" ? found : null;
    if (!cred) {
      await verifyPassword(input.password, await dummyPasswordHash());
      return null;
    }
    if (!(await verifyPassword(input.password, cred.password))) return null;
    if (cred.disabled) {
      throw new ScaffoldError("FORBIDDEN", `The account "${cred.actor_id}" is disabled.`, "Ask an admin to enable it (`scaffold user enable <id>`, or the Users screen).");
    }
    const sessionId = newSessionId();
    const now = this.clock.now();
    const expires_at = new Date(Date.parse(now) + SESSION_TTL_MS).toISOString();
    const actor: Actor = { id: cred.actor_id, kind: "human", display_name: cred.display_name };
    const role = toRole(cred.role);
    const log = this.loggerFor(new ActorScope(actor, null, role));
    await this.db.transaction().execute(async (trx) => {
      await this.sessions.purgeExpired(trx, now);
      await this.sessions.create(trx, { id_hash: hashSessionId(sessionId), actor_id: actor.id, now, expires_at, user_agent: userAgent?.slice(0, 512) ?? null });
      await trx.updateTable("actors").set({ last_seen_at: now }).where("id", "=", actor.id).execute();
      await log.log(trx, { action: "signed_in", summary: `${actor.display_name || actor.id} signed in${userAgent ? ` (${describeAgent(userAgent)})` : ""}` });
    });
    return { id: sessionId, actor, role, expires_at };
  }

  /**
   * Who a session cookie's id authenticates as, or null when it is unknown, expired or its user is
   * disabled (or no longer a human). Using a session renews it (30 days from now), written at most once a minute; renewal
   * and the actor's `last_seen_at` are bookkeeping, like a token's `last_used_at`, and log nothing.
   * An expired session found here is deleted.
   */
  async authenticate(sessionId: string): Promise<SessionIdentity | null> {
    if (!sessionId.startsWith("scs_")) return null;
    const idHash = hashSessionId(sessionId);
    const row = await this.sessions.find(this.db, idHash);
    if (!row || row.disabled || row.kind !== "human") return null;
    const now = this.clock.now();
    const nowMs = Date.parse(now);
    if (row.expires_at.getTime() <= nowMs) {
      await this.sessions.delete(this.db, idHash);
      return null;
    }
    let expires_at = row.expires_at.toISOString();
    const renewed = nowMs - row.last_seen_at.getTime() > SESSION_RENEW_AFTER_MS;
    if (renewed) {
      expires_at = new Date(nowMs + SESSION_TTL_MS).toISOString();
      await this.sessions.renew(this.db, idHash, now, expires_at);
      if (!row.actor_last_seen_at || nowMs - Date.parse(row.actor_last_seen_at) > SESSION_RENEW_AFTER_MS) {
        await this.db.updateTable("actors").set({ last_seen_at: now }).where("id", "=", row.actor_id).execute();
      }
    }
    return { actor: { id: row.actor_id, kind: "human", display_name: row.display_name }, role: toRole(row.role), expires_at, renewed };
  }

  /**
   * End the session with this cookie id (sign out); whether there was one. Holding the id is what
   * signs in, so it ends whoever's session it is, even when the request itself came with a bearer
   * token (a browser may send both); the entry is logged as the session's user.
   */
  async signOut(sessionId: string): Promise<boolean> {
    if (!sessionId.startsWith("scs_")) return false;
    const idHash = hashSessionId(sessionId);
    return this.db.transaction().execute(async (trx) => {
      const row = await this.sessions.find(trx, idHash);
      if (!row || !(await this.sessions.delete(trx, idHash))) return false;
      const actor: Actor = { id: row.actor_id, kind: "human", display_name: row.display_name };
      const log = actor.id === this.scope.actor.id ? this.activity : this.loggerFor(new ActorScope(actor, null, toRole(row.role)));
      await log.log(trx, { action: "signed_out", summary: `${actor.display_name || actor.id} signed out` });
      return true;
    });
  }

  /**
   * End every session of a user, signing them out of every browser; how many were ended. A person
   * may end their own; ending someone else's is admin-only. Their tokens are untouched.
   */
  async endSessions(user: string): Promise<number> {
    const id = this.scope.ref(user);
    if (id === this.scope.actor.id) requireOwnHuman(this.scope, "Ending your sessions", "Sign in to the web app as yourself to sign out everywhere.");
    else requireAdmin(this.scope, "Ending another user's sessions", "scaffold user disable <id>");
    return this.db.transaction().execute(async (trx) => {
      if (!(await this.users.get(trx, id))) {
        throw new ScaffoldError("NOT_FOUND", `User "${id}" not found.`, "List users (GET /api/users) to see their ids; only users with a password have sessions.");
      }
      const n = await this.sessions.deleteForActor(trx, id);
      const whose = id === this.scope.actor.id ? "their own" : `${id}'s`;
      await this.activity.log(trx, { action: "sessions_ended", summary: `${this.scope.who} ended ${whose} sessions (${n})` });
      return n;
    });
  }
}

/** A short label for a user agent in an activity summary: its first product token, e.g. "Mozilla/5.0". */
function describeAgent(userAgent: string): string {
  return userAgent.trim().split(/\s+/)[0]!.slice(0, 40);
}
