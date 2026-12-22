import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid, notFound, ScaffoldError } from "../../shared/errors.js";
import { conflictOnDuplicate } from "../../shared/unique-violation.js";
import { requireAdmin, requireOwnHuman } from "../../shared/permissions.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { normalizeActorId } from "../actor/actor-id.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { ActorRepository } from "../actor/actor.repository.js";
import { hashSessionId } from "../session/session-secret.js";
import type { SessionRepository } from "../session/session.repository.js";
import { checkPassword, hashPassword, verifyPassword } from "./password-hash.js";
import type { UserDTO } from "./user.dto.js";
import type { UserRepository } from "./user.repository.js";
import type { ChangePasswordInput, CreateUserInput, ResetPasswordInput } from "./user.shapes.js";

/**
 * Users: human actors with a password (PLAT-16, docs/suite/instance.md §2, decisions.md D87 (4)).
 * Admins create, list, disable, enable and reset them, over HTTP and the CLI; a person changes their
 * own password. Passwords are secrets, so they are set by people on their own connection
 * (`requireOwnHuman`, like tokens, D50) and never appear in activity. Disabling a user ends their
 * sessions and revokes their tokens and their agents' tokens, logging each.
 */
export class UserService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly actors: ActorRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
  ) {}

  /** Every user, by id (admins only). */
  async listUsers(): Promise<UserDTO[]> {
    requireAdmin(this.scope, "Listing users", "scaffold user list");
    return this.users.list(this.db);
  }

  /**
   * Give a human a password so they can sign in (admins only). The actor is created when missing; an
   * existing human (one who already has tokens, say) keeps their id and tokens. An agent can't be a user.
   */
  async createUser(input: CreateUserInput): Promise<UserDTO> {
    requireAdmin(this.scope, "Creating a user", "scaffold user create");
    requireOwnHuman(this.scope, "Creating a user", USERS_HINT);
    const id = normalizeActorId(input.id);
    checkPassword(input.password);
    const hash = await hashPassword(input.password);
    const role = input.role ?? "member";
    const ts = this.clock.now();
    return this.db.transaction().execute(async (trx) => {
      const actor = await trx.selectFrom("actors").select(["kind", "display_name"]).where("id", "=", id).executeTakeFirst();
      if (actor && actor.kind !== "human") {
        throw new ScaffoldError("CONFLICT", `"${id}" is an ${actor.kind}; only a human can be a user.`, "Choose another username for the person.");
      }
      const exists = () => new ScaffoldError("CONFLICT", `User "${id}" already exists.`, "Reset their password instead (PUT /api/users/:id/password, `scaffold user reset-password`).");
      if (await this.users.get(trx, id)) throw exists();
      // A concurrent create can pass both checks too; its inserts then hit the primary keys (PLAT-13).
      if (!actor) {
        await conflictOnDuplicate(trx.insertInto("actors").values({ id, kind: "human", display_name: input.display_name ?? null, description: null, created_at: ts, last_seen_at: null }).execute(), () => new ScaffoldError("CONFLICT", `"${id}" was just created by another call.`, "Try again: an existing human can still be made a user; an agent can't."), "actors_pkey");
      } else if (input.display_name !== undefined) {
        await trx.updateTable("actors").set({ display_name: input.display_name }).where("id", "=", id).execute();
      }
      await conflictOnDuplicate(
        trx
          .insertInto("user_credentials")
          .values({ actor_id: id, ...this.users.passwordColumns(hash), role, created_at: ts, updated_at: ts, password_changed_at: ts })
          .execute(),
        exists,
        "user_credentials_pkey",
      );
      await this.activity.log(trx, { action: "user_created", summary: `${this.scope.who} created ${role === "admin" ? "an admin" : "a member"} user ${input.display_name || actor?.display_name || id}${actor ? " for an existing actor" : ""}` });
      return (await this.users.get(trx, id))!;
    });
  }

  /**
   * Disable a user (admins only, not yourself): they can't sign in, their sessions end, and their
   * tokens and their agents' tokens are revoked, each logged. Enabling them again restores signing
   * in, not the tokens.
   */
  async disableUser(user: string): Promise<UserDTO> {
    requireAdmin(this.scope, "Disabling a user", "scaffold user disable");
    const id = normalizeActorId(user);
    if (id === this.scope.actor.id || id === this.scope.via) {
      throw new ScaffoldError("CONFLICT", "You can't disable yourself.", "Ask another admin to disable your account.");
    }
    const ts = this.clock.now();
    return this.db.transaction().execute(async (trx) => {
      const found = await this.existing(trx, id);
      if (found.disabled) throw new ScaffoldError("CONFLICT", `User "${id}" is already disabled.`, "Nothing to do; enable them with POST /api/users/:id/enable.");
      await trx.updateTable("user_credentials").set({ disabled: true, disabled_at: ts, updated_at: ts }).where("actor_id", "=", id).execute();
      const ended = await this.sessions.deleteForActor(trx, id);
      const holders = [id, ...(await this.actors.agentsWorkingFor(trx, id))];
      const tokens = await trx.selectFrom("api_tokens").select(["id", "actor_id", "label"]).where("actor_id", "in", holders).where("revoked_at", "is", null).orderBy("id").execute();
      // Only agents whose human really is this user: an owner chain can loop or run long (`principalOf`).
      const revoked = [];
      for (const t of tokens) if (t.actor_id === id || (await this.actors.principalOf(trx, t.actor_id)) === id) revoked.push(t);
      if (revoked.length > 0) await trx.updateTable("api_tokens").set({ revoked_at: ts }).where("id", "in", revoked.map((t) => t.id)).execute();
      await this.activity.log(trx, {
        action: "user_disabled",
        summary: `${this.scope.who} disabled user ${found.display_name || id}, ending ${ended} session${ended === 1 ? "" : "s"} and revoking ${revoked.length} access token${revoked.length === 1 ? "" : "s"}`,
        changes: { disabled: [false, true] },
      });
      for (const t of revoked) {
        const whose = t.actor_id === id ? `${id}'s` : `${t.actor_id}'s (an agent working for ${id})`;
        await this.activity.log(trx, { action: "token_revoked", summary: `${this.scope.who} revoked ${whose} access token ${t.id}${t.label ? ` (${t.label})` : ""} on disabling ${id}` });
      }
      return (await this.users.get(trx, id))!;
    });
  }

  /** Let a disabled user sign in again (admins only). Their revoked tokens stay revoked. */
  async enableUser(user: string): Promise<UserDTO> {
    requireAdmin(this.scope, "Enabling a user", "scaffold user enable");
    const id = normalizeActorId(user);
    const ts = this.clock.now();
    return this.db.transaction().execute(async (trx) => {
      const found = await this.existing(trx, id);
      if (!found.disabled) throw new ScaffoldError("CONFLICT", `User "${id}" isn't disabled.`, "Nothing to do.");
      await trx.updateTable("user_credentials").set({ disabled: false, disabled_at: null, updated_at: ts }).where("actor_id", "=", id).execute();
      await this.activity.log(trx, { action: "user_enabled", summary: `${this.scope.who} enabled user ${found.display_name || id}`, changes: { disabled: [true, false] } });
      return (await this.users.get(trx, id))!;
    });
  }

  /** Set a user's password (admins only), e.g. when they forgot it; it also ends all their sessions. */
  async resetPassword(user: string, input: ResetPasswordInput): Promise<UserDTO> {
    requireAdmin(this.scope, "Resetting a user's password", "scaffold user reset-password");
    requireOwnHuman(this.scope, "Resetting a user's password", USERS_HINT);
    const id = normalizeActorId(user);
    checkPassword(input.password, "The new password");
    const hash = await hashPassword(input.password);
    const ts = this.clock.now();
    return this.db.transaction().execute(async (trx) => {
      const found = await this.existing(trx, id);
      await trx.updateTable("user_credentials").set({ ...this.users.passwordColumns(hash), password_changed_at: ts, updated_at: ts }).where("actor_id", "=", id).execute();
      const ended = await this.sessions.deleteForActor(trx, id);
      await this.activity.log(trx, { action: "password_reset", summary: `${this.scope.who} reset the password of ${found.display_name || id}, ending ${ended} session${ended === 1 ? "" : "s"}` });
      return (await this.users.get(trx, id))!;
    });
  }

  /**
   * Break the glass (`scaffold server reset-admin <user>` on the database's host, decisions.md D89 (3)):
   * make `user` an enabled admin with a new password, ending their sessions. A human without a
   * password (token only) becomes a user; a missing one is created. Admins only, like every user
   * operation; the host commands act as an admin.
   */
  async restoreAdmin(user: string, input: ResetPasswordInput): Promise<UserDTO> {
    requireAdmin(this.scope, "Restoring an admin", "scaffold server reset-admin");
    requireOwnHuman(this.scope, "Restoring an admin", USERS_HINT);
    const id = normalizeActorId(user);
    checkPassword(input.password, "The new password");
    const hash = await hashPassword(input.password);
    const ts = this.clock.now();
    return this.db.transaction().execute(async (trx) => {
      const actor = await trx.selectFrom("actors").select(["kind", "display_name"]).where("id", "=", id).executeTakeFirst();
      if (actor && actor.kind !== "human") {
        throw new ScaffoldError("CONFLICT", `"${id}" is an ${actor.kind}; only a human can be an admin user.`, "Name a person's username, or a new one to create.");
      }
      if (!actor) {
        await conflictOnDuplicate(trx.insertInto("actors").values({ id, kind: "human", display_name: null, description: null, created_at: ts, last_seen_at: null }).execute(), () => new ScaffoldError("CONFLICT", `"${id}" was just created by another call.`, "Run the command again."), "actors_pkey");
      }
      const found = await this.users.get(trx, id);
      let ended = 0;
      if (found) {
        await trx
          .updateTable("user_credentials")
          .set({ ...this.users.passwordColumns(hash), role: "admin", disabled: false, disabled_at: null, password_changed_at: ts, updated_at: ts })
          .where("actor_id", "=", id)
          .execute();
        ended = await this.sessions.deleteForActor(trx, id);
      } else {
        await conflictOnDuplicate(
          trx.insertInto("user_credentials").values({ actor_id: id, ...this.users.passwordColumns(hash), role: "admin", created_at: ts, updated_at: ts, password_changed_at: ts }).execute(),
          () => new ScaffoldError("CONFLICT", `User "${id}" was just created by another call.`, "Run the command again."),
          "user_credentials_pkey",
        );
      }
      const changes: Record<string, [unknown, unknown]> = {};
      if (found && found.role !== "admin") changes.role = [found.role, "admin"];
      if (found?.disabled) changes.disabled = [true, false];
      const name = actor?.display_name || id;
      const what = found ? `reset the password of ${name}${changes.role ? ", made them an admin" : ""}${changes.disabled ? ", enabled them" : ""} and ended ${ended} session${ended === 1 ? "" : "s"}` : `created an admin user ${name}${actor ? " for an existing actor" : ""}`;
      await this.activity.log(trx, { action: "admin_restored", summary: `${this.scope.who} ${what} on the server host (reset-admin)`, changes: Object.keys(changes).length ? changes : undefined });
      return (await this.users.get(trx, id))!;
    });
  }

  /**
   * Change the caller's own password, given the current one. Their other sessions end; the one the
   * request came with (`keepSession`, the cookie's id) stays signed in.
   */
  async changePassword(input: ChangePasswordInput, keepSession?: string): Promise<UserDTO> {
    requireOwnHuman(this.scope, "Changing your password", "Sign in to the web app as yourself to change your password.");
    const id = this.scope.actor.id;
    const cred = await this.users.credential(this.db, id);
    if (!cred) throw notFound(`A password for ${id}`, "You sign in with a token only; ask an admin to create your user (`scaffold user create`).");
    if (!(await verifyPassword(input.current_password, cred.password))) {
      throw new ScaffoldError("FORBIDDEN", "The current password is wrong.", "Enter the password you signed in with; if you forgot it, ask an admin to reset it.");
    }
    checkPassword(input.new_password, "The new password");
    if (input.new_password === input.current_password) throw invalid("The new password is the same as the current one.", "Choose a different password.");
    const hash = await hashPassword(input.new_password);
    const ts = this.clock.now();
    return this.db.transaction().execute(async (trx) => {
      await trx.updateTable("user_credentials").set({ ...this.users.passwordColumns(hash), password_changed_at: ts, updated_at: ts }).where("actor_id", "=", id).execute();
      const ended = await this.sessions.deleteForActor(trx, id, keepSession === undefined ? undefined : hashSessionId(keepSession));
      await this.activity.log(trx, { action: "password_changed", summary: `${this.scope.who} changed their password${ended ? `, ending ${ended} other session${ended === 1 ? "" : "s"}` : ""}` });
      return (await this.users.get(trx, id))!;
    });
  }

  private async existing(db: Db, id: string): Promise<UserDTO> {
    const found = await this.users.get(db, id);
    if (!found) throw notFound(`User "${id}"`, "List users (GET /api/users, `scaffold user list`) to see their ids.");
    return found;
  }
}

/** Where a person manages users instead, for `requireOwnHuman`'s refusal (agents and personas). */
const USERS_HINT = "An admin manages users in the web app or with `scaffold user` on their own token, never through an agent.";
