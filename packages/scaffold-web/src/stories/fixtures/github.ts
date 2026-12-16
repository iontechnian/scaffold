// Story fixtures: the instance's GitHub connection, as GET /api/github/connection returns it to an admin.
import type { GitHubConnectionDTO } from "../../api";

export function githubConnection(patch: Partial<GitHubConnectionDTO> = {}): GitHubConnectionDTO {
  return {
    connected: true,
    status: "ok",
    status_reason: null,
    login: "octocat",
    token_last4: "9fQ2",
    scopes: null,
    expires_at: "2027-03-01T00:00:00.000Z",
    connected_by: "sam",
    connected_at: "2026-12-01T09:30:00.000Z",
    verified_at: "2026-12-01T09:30:00.000Z",
    ...patch,
  };
}

export const notConnected: GitHubConnectionDTO = {
  connected: false,
  status: null,
  status_reason: null,
  login: null,
  token_last4: null,
  scopes: null,
  expires_at: null,
  connected_by: null,
  connected_at: null,
  verified_at: null,
};

export const lockedConnection = githubConnection({
  status: "locked",
  status_reason: "The token was stored under another SCAFFOLD_SECRET_KEY. Set the old key back, or connect again with a token below.",
});
