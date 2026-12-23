import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { spaceTree, type TreeLeaf } from "../../space-tree";
import { collections, folder, space, storyFolderActions, resetSidebarCollapse } from "../../stories/fixtures";
import { FolderGroup } from "./FolderGroup";

const entry = spaceTree(space(), collections).folders[0]!;
// The leaves as plain rows: ListRow and CollectionRow have stories of their own.
const renderLeaf = (l: TreeLeaf) => (
  <div key={l.kind === "list" ? l.list.id : l.collection.id} className="nav-item list in-folder">
    <span className="truncate">{l.kind === "list" ? l.list.name : l.collection.name}</span>
  </div>
);

const meta = {
  title: "Sidebar/FolderGroup",
  // Folders and spaces start expanded, whatever an earlier story collapsed (kept in localStorage).
  beforeEach: resetSidebarCollapse,
  component: FolderGroup,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: { entry, isActive: () => false, renderLeaf, onNewList: fn(), onNewCollection: fn(), actions: storyFolderActions(fn) },
} satisfies Meta<typeof FolderGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Release 1 with its milestone list and its collection; the heading collapses it (kept per browser). */
export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("Beta")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Release 1" }));
    await expect(canvas.queryByText("Beta")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: /Release 1/ }));
  },
};

/** A folder with nothing in it. */
export const Empty: Story = { args: { entry: { folder: folder({ name: "Later" }), leaves: [] } } };
