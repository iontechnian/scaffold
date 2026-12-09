// Story fixtures: a space's GitHub repository, as GET /api/spaces/:space/github returns it.
import type { SpaceRepoDTO } from "../../api/space-repos";

export function spaceRepo(patch: Partial<SpaceRepoDTO> = {}): SpaceRepoDTO {
  return {
    space: "WEB",
    repo: "acme/web",
    url: "https://github.com/acme/web",
    repo_id: "123456789",
    default_branch: "main",
    set_by: "sam",
    set_at: "2026-12-02T14:05:00.000Z",
    ...patch,
  };
}

/** A space without a repo: every field but `space` is null. */
export const noSpaceRepo: SpaceRepoDTO = spaceRepo({ repo: null, url: null, repo_id: null, default_branch: null, set_by: null, set_at: null });
