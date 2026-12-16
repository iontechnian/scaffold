/** The repository permissions the token needs (docs/suite/github.md §3), all read-only. */
export const GITHUB_PERMISSIONS: { name: string; why: string }[] = [
  { name: "Metadata", why: "always included; finds the repositories" },
  { name: "Pull requests", why: "the pull requests and their reviews" },
  { name: "Commit statuses", why: "the checks shown on a pull request" },
  { name: "Contents", why: "check runs, for the combined checks state" },
];

const NEW_TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

/** How to make the token: a fine-grained one, the repositories the spaces use, read access to each permission listed. */
export function GitHubPermissions() {
  return (
    <div className="github-permissions">
      <p className="settings-help">
        Create a{" "}
        <a href={NEW_TOKEN_URL} target="_blank" rel="noreferrer">
          fine-grained personal access token
        </a>{" "}
        for the owner of the spaces' repositories, give it access to those repositories, and grant <b>Read-only</b> on:
      </p>
      <ul className="github-permission-list">
        {GITHUB_PERMISSIONS.map((p) => (
          <li key={p.name}>
            <b>{p.name}</b>: read <span className="muted">({p.why})</span>
          </li>
        ))}
      </ul>
      <p className="settings-help small">A classic token with the <code>repo</code> scope works too, and covers repositories of several owners.</p>
    </div>
  );
}
