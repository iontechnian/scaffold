import type { Role } from "../actor/role.js";
import type { AccessTokenDTO } from "../token/token.dto.js";

/** Where a `scaffold login` request comes from (the server reads these from the request). */
export interface CliLoginClient {
  ip?: string | null;
  user_agent?: string | null;
}

/** `POST /api/cli-login/start`: the CLI keeps `device_code` to itself and shows `user_code`. */
export interface CliLoginStartDTO {
  device_code: string;
  user_code: string;
  expires_at: string;
  /** Seconds between polls. */
  interval: number;
}

/** A request as the person approving it sees it (`GET /api/cli-login/requests/:code`). */
export interface CliLoginDTO {
  user_code: string;
  label: string | null;
  client_address: string | null;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
  status: "pending" | "approved" | "denied";
  /** Who approved or denied it. */
  decided_by: string | null;
}

/**
 * `POST /api/cli-login/poll`: `pending` until the person decides; `approved` carries the new token
 * (once: the request is gone after this answer), `denied` nothing.
 */
export type CliLoginPollDTO =
  | { status: "pending"; expires_at: string; interval: number }
  | { status: "denied" }
  | { status: "approved"; role: Role; token: AccessTokenDTO & { token: string } };
