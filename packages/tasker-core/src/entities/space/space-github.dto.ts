/**
 * The GitHub repository a space works against, as SpaceDTO shows it (docs/suite/github.md §4,
 * decisions.md D64). The repo belongs to the GitHub module, which Tasker can't import, so Tasker
 * declares the field and GitHub's `SpaceRepoPart`, passed in through `TaskerNeeds.spaceParts`,
 * fills it (as Docs fills `TaskAttachment`, D38). The server's composition checks that they fit.
 */
export interface SpaceGitHub {
  /** GitHub's canonical `owner/name`. */
  repo: string;
  /** The repository on GitHub. */
  url: string;
}

/** On SpaceDTO when GitHub is loaded and the space has a repo; absent otherwise. */
export interface SpaceGitHubPart {
  github?: SpaceGitHub;
}
