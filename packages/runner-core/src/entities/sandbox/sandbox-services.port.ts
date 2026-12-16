/**
 * What reading a sandbox definition takes from Tasker at call time (decisions.md D74, D82), typed
 * structurally so runner-core never imports tasker-core or github-core: the adapter passes its
 * request's merged services. A space's key, name, archived flag and, when GitHub is loaded, its repo
 * (SpaceDTO's `github`, D64), which is what a definition without `repos` clones.
 */
export interface SandboxTaskerServices {
  spaces: {
    getSpace(ref: string): Promise<SandboxSpaceSource>;
  };
}

/** The fields of Tasker's SpaceDTO a definition reads. */
export interface SandboxSpaceSource {
  id: string;
  key: string;
  name: string;
  archived?: boolean;
  github?: { repo: string };
}
