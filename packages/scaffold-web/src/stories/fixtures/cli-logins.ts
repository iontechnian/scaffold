// Story fixtures: a CLI sign-in waiting for approval (PLAT-22), as GET /api/cli-login/requests/:code returns it.
import type { CliLoginDTO } from "../../api";

export function cliLogin(patch: Partial<CliLoginDTO> = {}): CliLoginDTO {
  const created = Date.now() - 20_000;
  return {
    user_code: "BDFG-HJKL",
    label: "sams-laptop",
    client_address: "203.0.113.9",
    user_agent: "node",
    created_at: new Date(created).toISOString(),
    expires_at: new Date(created + 600_000).toISOString(),
    status: "pending",
    decided_by: null,
    ...patch,
  };
}
