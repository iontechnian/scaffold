// Story fixtures: the sidebar's collection behaviour (`SidebarDocs`) and folder actions (`FolderActions`), with
// every callback made by `spy` (stories pass Storybook's `fn`, so the calls show in the Actions panel).
import type { DocActions } from "../../components/docs/doc-actions";
import type { FolderActions } from "../../components/sidebar/folder-actions";
import type { SidebarDocs } from "../../components/sidebar/sidebar-docs";
import { docTree } from "./docs";

type Spy = () => (...args: any[]) => any;
const noop: Spy = () => () => {};

/** No collection open, unless `patch` opens one (`openKey` and `tree`). */
export function sidebarDocs(spy: Spy = noop, patch: Partial<SidebarDocs> = {}): SidebarDocs {
  return {
    openKey: undefined,
    activeDoc: undefined,
    showsItem: false,
    tree: null,
    open: spy(),
    openDoc: spy(),
    newDoc: spy(),
    newCollection: spy(),
    move: spy(),
    moveCollection: spy(),
    chooseSpace: spy(),
    renameCollection: spy(),
    archiveCollection: spy(),
    showArchived: false,
    setShowArchived: spy(),
    docActions: storyDocActions(spy),
    ...patch,
  };
}

/** Architecture open in the sidebar, showing its page tree. */
export const openArchitecture = (spy: Spy = noop): SidebarDocs => sidebarDocs(spy, { openKey: "arch", tree: docTree(), activeDoc: "auth", showsItem: true });

/** The doc actions (archive, restore, delete) of an admin, unless `admin` is false. */
export function storyDocActions(spy: Spy = noop, admin = true): DocActions {
  return { admin, archive: spy(), restore: spy(), remove: spy() };
}

export function storyFolderActions(spy: Spy = noop): FolderActions {
  return { rename: spy(), archive: spy(), restore: spy(), restoreList: spy(), setMilestone: spy() };
}

/**
 * Forgets which folders and spaces this browser keeps collapsed (the keys of `sidebar/collapsed-folders.ts`
 * and `sidebar/collapsed-spaces.ts`), so a sidebar story starts expanded whatever an earlier one toggled.
 * Sidebar stories with a collapsible folder or space use it as their meta's `beforeEach`.
 */
export function resetSidebarCollapse(): void {
  for (const key of ["scaffold.sidebar.collapsedFolders", "scaffold.sidebar.collapsedSpaces"]) {
    try {
      localStorage.removeItem(key);
    } catch {
      // No storage: nothing was kept either.
    }
  }
}
