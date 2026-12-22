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
import type { NewSession, SessionIdentity, SignInClient } from "./session.dto.js";
import type { SessionRepository } from "./session.repository.js";
import type { SignInInput } from "./session.shapes.js";
import type { SignInAttemptRepository } from "./sign-in-attempt.repository.js";
import { SIGN_IN_FORGET_AFTER_MS, SIGN_IN_FREE_ATTEMPTS, signInLockMs, signInThrottleKey, type SignInThrottleKind } from "./sign-in-throttle.js";

/** A key the sign-in throttle counts an attempt under, with what the lockout's entry names. */
interface ThrottleKey {
  kind: SignInThrottleKind;
  key: string;
  /** How the activity entry names it: the user's name only when the username exists, the address. */
  label: string;
}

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
    private readonly attempts: SignInAttemptRepository,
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
   *
   * Attempts are throttled per username and per client address (PLAT-25, `sign-in-throttle.ts`):
   * each is claimed under both keys before the username is looked up or the password checked, so
   * parallel guesses can't get past the threshold and a locked username that doesn't exist answers
   * the same as one that does; while either key is locked, RATE_LIMITED (429) with
   * `details.retry_after` in seconds. A success clears the username's streak and the address's while
   * it is under its threshold. A key's first lock in a streak is logged, naming the user (only if
   * the username exists) or the address, never what was typed.
   */
  async signIn(input: SignInInput, client: SignInClient = {}): Promise<NewSession | null> {
    const userAgent = client.user_agent;
    let id: string | null;
    try {
      id = normalizeActorId(input.username);
    } catch {
      id = null;
    }
    const username = id ?? input.username.trim().toLowerCase();
    const userKey = signInThrottleKey("user", username);
    const keys: ThrottleKey[] = [{ kind: "user", key: userKey, label: "an unknown username" }];
    if (client.ip) keys.push({ kind: "ip", key: signInThrottleKey("ip", client.ip), label: client.ip });
    const claimed = await this.claimAttempt(keys);
    const found = id ? await this.users.credential(this.db, id) : null;
    // A credential only ever signs in as a human (`ActorService.registerAgent` refuses to convert a
    // user); an actor that is somehow no longer one counts as no user at all.
    const cred = found?.kind === "human" ? found : null;
    if (!cred) {
      await verifyPassword(input.password, await dummyPasswordHash());
      await this.logLocks(keys, claimed);
      return null;
    }
    keys[0]!.label = `"${cred.display_name || cred.actor_id}"`;
    if (!(await verifyPassword(input.password, cred.password))) {
      await this.logLocks(keys, claimed);
      return null;
    }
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
      await this.attempts.clear(trx, userKey);
      for (const k of keys) if (k.kind === "ip") await this.attempts.clearUpTo(trx, k.key, SIGN_IN_FREE_ATTEMPTS.ip);
      await this.sessions.create(trx, { id_hash: hashSessionId(sessionId), actor_id: actor.id, now, expires_at, user_agent: userAgent?.slice(0, 512) ?? null });
      await trx.updateTable("actors").set({ last_seen_at: now }).where("id", "=", actor.id).execute();
      await log.log(trx, { action: "signed_in", summary: `${actor.display_name || actor.id} signed in${userAgent ? ` (${describeAgent(userAgent)})` : ""}` });
    });
    return { id: sessionId, actor, role, expires_at };
  }

  /**
   * Claim one attempt under each key before its password is checked: in one transaction holding
   * each key's row lock, refuse (RATE_LIMITED, nothing counted) when any key is locked, else count
   * the attempt and, once a key's streak reaches its threshold, lock it for the attempts after this
   * one. So of a burst of parallel guesses only the threshold's worth get checked. Returns each
   * key's streak including this attempt.
   */
  private async claimAttempt(keys: ThrottleKey[]): Promise<number[]> {
    const now = this.clock.now();
    const nowMs = Date.parse(now);
    const forgetBefore = new Date(nowMs - SIGN_IN_FORGET_AFTER_MS).toISOString();
    return this.db.transaction().execute(async (trx) => {
      await this.attempts.purge(trx, now, forgetBefore);
      const streaks: number[] = [];
      let lockedUntil = 0;
      // Always user, then ip: one order, so concurrent claims can't deadlock.
      for (const k of keys) {
        const row = await this.attempts.lockRow(trx, k.key, now);
        if (row.locked_until && row.locked_until.getTime() > nowMs) lockedUntil = Math.max(lockedUntil, row.locked_until.getTime());
        streaks.push(row.last_attempt_at.getTime() < nowMs - SIGN_IN_FORGET_AFTER_MS ? 1 : row.attempts + 1);
      }
      if (lockedUntil > 0) {
        const retryAfter = Math.max(1, Math.ceil((lockedUntil - nowMs) / 1000));
        // Rolls the transaction back: nothing is counted for a refused attempt.
        throw new ScaffoldError(
          "RATE_LIMITED",
          `Too many failed sign-in attempts. Try again in ${retryAfter} s.`,
          `Wait ${retryAfter} seconds (the Retry-After header) before signing in again; each further failure doubles the wait, up to 15 minutes. If you forgot your password, ask an admin to reset it (\`scaffold user reset-password\`).`,
          { retry_after: retryAfter },
        );
      }
      for (const [i, k] of keys.entries()) {
        const ms = signInLockMs(k.kind, streaks[i]!);
        await this.attempts.update(trx, k.key, { attempts: streaks[i]!, last_attempt_at: now, locked_until: ms > 0 ? new Date(nowMs + ms).toISOString() : null });
      }
      return streaks;
    });
  }

  /**
   * After a failed attempt, log each key that this attempt locked for the first time in its streak
   * (later locks only extend it). Logged as the caller (the server's base handle): nobody is signed
   * in, and the user named didn't do it.
   */
  private async logLocks(keys: ThrottleKey[], streaks: number[]) {
    for (const [i, k] of keys.entries()) {
      if (streaks[i] !== SIGN_IN_FREE_ATTEMPTS[k.kind]) continue;
      const ms = signInLockMs(k.kind, streaks[i]!);
      const what = k.kind === "user" ? `Sign-in as ${k.label}` : `Sign-in from ${k.label}`;
      await this.activity.log(this.db, { action: "sign_in_locked", summary: `${what} locked for ${ms / 1000} s after ${streaks[i]} failed attempts in a row` });
    }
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
