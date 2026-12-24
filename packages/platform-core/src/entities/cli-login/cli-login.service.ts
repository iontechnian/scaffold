import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid, ScaffoldError } from "../../shared/errors.js";
import { requireAdmin, requireOwnHuman } from "../../shared/permissions.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { ActorScope } from "../actor/actor-scope.js";
import { toRole } from "../actor/role.js";
import type { TokenService } from "../token/token.service.js";
import type { UserRepository } from "../user/user.repository.js";
import { CLI_LOGIN_MAX_PENDING, CLI_LOGIN_POLL_SECONDS, CLI_LOGIN_START_LOCK, CLI_LOGIN_TTL_MS, hashDeviceCode, newDeviceCode, newUserCode, normalizeUserCode } from "./cli-login-code.js";
import type { CliLoginClient, CliLoginDTO, CliLoginPollDTO, CliLoginStartDTO } from "./cli-login.dto.js";
import type { CliLoginRepository, CliLoginRow } from "./cli-login.repository.js";
import type { ApproveCliLoginInput, PollCliLoginInput, StartCliLoginInput } from "./cli-login.shapes.js";

/** How long after a decision the CLI may still collect it, even past the request's 10 minutes. */
const COLLECT_WITHIN_MS = 60_000;

const AGAIN = "Run `scaffold login <url>` again for a new code.";

/**
 * `scaffold login` through the browser (PLAT-22, docs/suite/instance.md §4, decisions.md D97), in the
 * style of OAuth's device flow, so the CLI needs no local port. The CLI starts a request and polls
 * it with its secret device code (`start` and `poll` run on the server's base handle, before anyone
 * is signed in, and depend on no scope); a person signed in to the web app approves or denies it by
 * its user code (`get`, `approve`, `deny`, on their own connection: agents and personas are refused,
 * D50). Approving stores no token: the next poll takes the approved request and issues a CLI token
 * for the person who approved it (`TokenService.createCliToken` in their scope, logged as theirs),
 * so the secret goes only to the CLI. Starting and polling write no activity (no one is signed in
 * yet); a decision is logged, and so is the token it issues.
 */
export class CliLoginService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly logins: CliLoginRepository,
    private readonly users: UserRepository,
    private readonly activity: ActivityLogger,
    /** A token service for another scope: the token is issued as the person who approved it, not the caller. */
    private readonly tokensFor: (scope: ActorScope) => TokenService,
    private readonly clock: Clock,
  ) {}

  /**
   * A new request for the CLI. RATE_LIMITED while too many are waiting: from this client address,
   * from unknown addresses together (when this one's is unknown), or in all (`CLI_LOGIN_MAX_PENDING`).
   * Counting and inserting happen under one advisory lock, so parallel starts can't pass the caps.
   */
  async start(input: StartCliLoginInput = {}, client: CliLoginClient = {}): Promise<CliLoginStartDTO> {
    const now = this.clock.now();
    const expires_at = new Date(Date.parse(now) + CLI_LOGIN_TTL_MS).toISOString();
    const address = client.ip ?? null;
    const device_code = newDeviceCode();
    const row = { device_code_hash: hashDeviceCode(device_code), label: input.label ?? null, client_address: address, user_agent: client.user_agent?.slice(0, 512) ?? null, now, expires_at };
    return this.db.transaction().execute(async (trx) => {
      await this.logins.lock(trx, CLI_LOGIN_START_LOCK);
      await this.logins.purgeExpired(trx, now);
      const cap = address === null ? CLI_LOGIN_MAX_PENDING.unknownAddress : CLI_LOGIN_MAX_PENDING.address;
      if ((await this.logins.countPending(trx, now, address)) >= cap || (await this.logins.countPending(trx, now)) >= CLI_LOGIN_MAX_PENDING.total) {
        const retryAfter = 60;
        throw new ScaffoldError(
          "RATE_LIMITED",
          "Too many CLI sign-ins are waiting for approval.",
          `Wait a minute and run \`scaffold login\` again, or paste a token instead: \`scaffold login <url> --token\` with a CLI token from the web app's Access tokens screen.${address === null ? " (The server can't tell this client's address, so it shares this limit with every such client; behind a proxy, an admin lists it in SCAFFOLD_TRUSTED_PROXIES.)" : ""}`,
          { retry_after: retryAfter },
        );
      }
      for (;;) {
        const user_code = newUserCode();
        if (await this.logins.create(trx, { ...row, user_code })) return { device_code, user_code, expires_at, interval: CLI_LOGIN_POLL_SECONDS };
      }
    });
  }

  /** A request as the person approving it sees it, by its user code. */
  async get(code: string): Promise<CliLoginDTO> {
    requireOwnHuman(this.scope, "Approving a CLI sign-in", HINT);
    return toDto(await this.find(code));
  }

  /** Approve a waiting request: the CLI's next poll gets a CLI token for the caller, with `role` (theirs or lower) and `label`. */
  async approve(code: string, input: ApproveCliLoginInput = {}): Promise<CliLoginDTO> {
    requireOwnHuman(this.scope, "Approving a CLI sign-in", HINT);
    const role = input.role ?? "member";
    if (role === "admin") requireAdmin(this.scope, "Approving an admin CLI token", "approve it as member, or sign in as an admin");
    return this.decide(code, "approved", role, input.label);
  }

  /** Deny a waiting request: the CLI stops waiting and gets no token. */
  async deny(code: string): Promise<CliLoginDTO> {
    requireOwnHuman(this.scope, "Denying a CLI sign-in", HINT);
    return this.decide(code, "denied", null, undefined);
  }

  /**
   * The CLI's poll: pending while the person hasn't decided; once they have, the answer, given once
   * (the request is deleted), with the new token when approved. NOT_FOUND for an unknown, expired
   * or already collected request. FORBIDDEN when the approver's account was disabled since.
   */
  async poll(input: PollCliLoginInput): Promise<CliLoginPollDTO> {
    const hash = hashDeviceCode(input.device_code);
    const now = this.clock.now();
    const row = await this.logins.byDeviceCode(this.db, hash);
    if (!row) throw new ScaffoldError("NOT_FOUND", "This CLI sign-in is unknown: it was already collected, or it expired.", AGAIN);
    if (row.decision === null) {
      if (row.expires_at.getTime() > Date.parse(now)) return { status: "pending", expires_at: row.expires_at.toISOString(), interval: CLI_LOGIN_POLL_SECONDS };
      await this.logins.delete(this.db, hash);
      throw expired();
    }
    const taken = await this.logins.take(this.db, hash);
    if (!taken) throw new ScaffoldError("NOT_FOUND", "This CLI sign-in was already collected.", AGAIN);
    if (taken.expires_at.getTime() <= Date.parse(now)) throw expired();
    if (taken.decision === "denied") return { status: "denied" };
    const approver = await this.db.selectFrom("actors").select(["id", "kind", "display_name"]).where("id", "=", taken.decided_by!).executeTakeFirst();
    const cred = approver ? await this.users.credential(this.db, approver.id) : null;
    if (!approver || approver.kind !== "human" || cred?.disabled) {
      throw new ScaffoldError("FORBIDDEN", `${taken.decided_by} approved this sign-in but can no longer sign in.`, `Ask someone with an active account to approve a new one. ${AGAIN}`);
    }
    const role = toRole(taken.role);
    const scope = new ActorScope({ id: approver.id, kind: "human", display_name: approver.display_name }, null, role);
    const token = await this.tokensFor(scope).createCliToken({ role, label: taken.label ?? undefined });
    return { status: "approved", role, token };
  }

  private async decide(code: string, decision: "approved" | "denied", role: string | null, label: string | undefined): Promise<CliLoginDTO> {
    const row = await this.find(code);
    if (row.decision !== null) throw alreadyDecided(row);
    const now = this.clock.now();
    const expires_at = new Date(Math.max(row.expires_at.getTime(), Date.parse(now) + COLLECT_WITHIN_MS)).toISOString();
    const by = this.scope.actor.id;
    const kept = label ?? row.label;
    return this.db.transaction().execute(async (trx) => {
      if (!(await this.logins.decide(trx, row.user_code, { decision, by, now, role, label: kept, expires_at }))) {
        const again = await this.logins.byUserCode(trx, row.user_code);
        throw again?.decision ? alreadyDecided(again) : expired();
      }
      const from = row.client_address ? ` from ${row.client_address}` : "";
      const what = decision === "approved" ? `approved a CLI sign-in${from} (${row.user_code}), for a ${role} token${kept ? ` labelled "${kept}"` : ""}` : `denied a CLI sign-in${from} (${row.user_code})`;
      await this.activity.log(trx, { action: decision === "approved" ? "cli_login_approved" : "cli_login_denied", summary: `${this.scope.who} ${what}` });
      return toDto({ ...row, decision, decided_by: by, decided_at: new Date(now), role, label: kept, expires_at: new Date(expires_at) });
    });
  }

  /** A request by its user code: VALIDATION for something that can't be one, NOT_FOUND for an unknown or expired one. */
  private async find(raw: string): Promise<CliLoginRow> {
    const code = normalizeUserCode(raw);
    if (!code) throw invalid(`"${raw}" isn't a CLI sign-in code.`, "The code is eight letters, like BDFG-HJKL, as `scaffold login` prints it.");
    const row = await this.logins.byUserCode(this.db, code);
    if (!row || row.expires_at.getTime() <= Date.parse(this.clock.now())) throw new ScaffoldError("NOT_FOUND", `There is no CLI sign-in ${code} waiting.`, `It may have expired (they last 10 minutes) or been collected already. ${AGAIN}`);
    return row;
  }
}

const HINT = "Approve it in a browser where you are signed in to the web app as yourself.";

const expired = () => new ScaffoldError("NOT_FOUND", "This CLI sign-in expired before it was collected.", AGAIN);

const alreadyDecided = (row: CliLoginRow) => new ScaffoldError("CONFLICT", `CLI sign-in ${row.user_code} was already ${row.decision} by ${row.decided_by}.`, `Nothing to do. ${AGAIN}`);

function toDto(row: CliLoginRow): CliLoginDTO {
  return {
    user_code: row.user_code,
    label: row.label,
    client_address: row.client_address,
    user_agent: row.user_agent,
    created_at: row.created_at.toISOString(),
    expires_at: row.expires_at.toISOString(),
    status: row.decision ?? "pending",
    decided_by: row.decided_by,
  };
}
