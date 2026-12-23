// Story fixtures: the sidebar's collection behaviour (`SidebarDocs`) and folder actions (`FolderActions`), with
// every callback made by `spy` (stories pass Storybook's `fn`, so the calls show in the Actions panel).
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
    ...patch,
  };
}

/** Architecture open in the sidebar, showing its page tree. */
export const openArchitecture = (spy: Spy = noop): SidebarDocs => sidebarDocs(spy, { openKey: "arch", tree: docTree(), activeDoc: "auth", showsItem: true });

export function storyFolderActions(spy: Spy = noop): FolderActions {
  return { rename: spy(), archive: spy(), restore: spy(), restoreList: spy(), setMilestone: spy() };
}
