import { api, type FolderDTO, type ListDTO } from "../../api";

/** What the sidebar can do to a folder or a list (archived lists, TASKER-44; milestones, SCAFF-3); built once in Workspace. */
export interface FolderActions {
  rename: (folder: FolderDTO) => void;
  archive: (folder: FolderDTO) => void;
  restore: (folder: FolderDTO) => void;
  /** Restore an archived list; with `moveOut` (its folder is archived too) also take it out of the folder, so it shows again. */
  restoreList: (list: ListDTO, moveOut: boolean) => void;
  /** Make a list a milestone, or a plain list again (SCAFF-3). */
  setMilestone: (list: ListDTO, milestone: boolean) => void;
}

/**
 * Archive and restore call the API and refresh; renaming opens the workspace's rename dialog. A failure
 * goes to `onFailure` as it is, so the workspace can ask for sign-in or show the server's hint (SCAFF-13).
 */
export function folderActions(onRename: (folder: FolderDTO) => void, refresh: () => void, onFailure: (e: unknown) => void): FolderActions {
  const done = (p: Promise<unknown>) => p.then(refresh, onFailure);
  return {
    rename: onRename,
    archive: (f) => done(api.updateFolder(f.space, f.id, { archived: true })),
    restore: (f) => done(api.updateFolder(f.space, f.id, { archived: false })),
    restoreList: (l, moveOut) => done(api.updateList(l.id, moveOut ? { archived: false, folder: null } : { archived: false })),
    setMilestone: (l, milestone) => done(api.updateList(l.id, { milestone })),
  };
}
