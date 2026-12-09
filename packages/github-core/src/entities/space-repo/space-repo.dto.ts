/**
 * A space's GitHub repository (github.md §4): `GET`/`PUT`/`DELETE /api/spaces/:space/github` and the
 * CLI's `github repo`. A space without one has `repo` and every other field null.
 */
export interface SpaceRepoDTO {
  /** The space's key. */
  space: string;
  /** GitHub's canonical `owner/name`; null when the space has no repo. */
  repo: string | null;
  url: string | null;
  /** GitHub's numeric id, as text. */
  repo_id: string | null;
  default_branch: string | null;
  set_by: string | null;
  set_at: string | null;
}

/** What clearing answers: the space without a repo, and which repo was removed (null when it had none). */
export interface ClearedSpaceRepoDTO extends SpaceRepoDTO {
  cleared: string | null;
}
