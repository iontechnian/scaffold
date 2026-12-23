import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { spaceTree } from "../../space-tree";
import { collections, openArchitecture, sidebarDocs, space, storyFolderActions, resetSidebarCollapse } from "../../stories/fixtures";
import { SpaceLists } from "./SpaceLists";

const meta = {
  title: "Sidebar/SpaceLists",
  // Folders and spaces start expanded, whatever an earlier story collapsed (kept in localStorage).
  beforeEach: resetSidebarCollapse,
  component: SpaceLists,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: {
    tree: spaceTree(space(), collections),
    activeList: undefined,
    onOpenList: fn(),
    onMoveList: fn(),
    onNewList: fn(),
    onNewCollection: fn(),
    folderActions: storyFolderActions(fn),
    docs: sidebarDocs(fn),
  },
} satisfies Meta<typeof SpaceLists>;
export default meta;
type Story = StoryObj<typeof meta>;

/** WEB's tree: the Release 1 folder, then its lists and the Architecture collection. */
export const Tree: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Frontend/ }));
    await expect(args.onOpenList).toHaveBeenCalledWith("lst_frontend");
  },
};

export const ListOpen: Story = { args: { activeList: "lst_backend" } };

export const CollectionOpen: Story = { args: { docs: openArchitecture(fn) } };

/** Lists only, no folders or collections. */
export const ListsOnly: Story = { args: { tree: spaceTree(space({ folders: [] }), []) } };
