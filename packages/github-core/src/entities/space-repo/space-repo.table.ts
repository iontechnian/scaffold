/**
 * `github_space_repos`: the repository a space works against (docs/suite/github.md §4, decisions.md
 * D64), one row per space. Several spaces may name the same repo. `repo_id` is GitHub's numeric id as
 * text, so the setting survives a rename on GitHub; `owner` and `name` are GitHub's canonical spelling.
 */
export interface GitHubSpaceReposTable {
  /** Tasker's space id (`spc_...`), from the `space://` link's stable form. */
  space_id: string;
  repo_id: string;
  owner: string;
  name: string;
  default_branch: string;
  set_by: string;
  set_at: string;
}
