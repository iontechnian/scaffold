import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import type { ViewDTO } from "../../api";
import { defaultFilters } from "../../filters";
import type { Route } from "../../route";
import { collections, needsReview, overview, sidebarDocs, storyFolderActions, resetSidebarCollapse } from "../../stories/fixtures";
import { SpaceGroup } from "./SpaceGroup";

const route: Route = { view: "all", mode: "board", filters: defaultFilters() };
const viewItem = (v: ViewDTO) => (
  <div key={v.id} className="nav-item view">
    <span className="truncate">{v.name}</span>
  </div>
);

const meta = {
  title: "Sidebar/SpaceGroup",
  // Folders and spaces start expanded, whatever an earlier story collapsed (kept in localStorage).
  beforeEach: resetSidebarCollapse,
  component: SpaceGroup,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: {
    space: overview().spaces[0]!,
    collections: collections.slice(0, 2),
    views: [needsReview],
    viewItem,
    route,
    boardActive: false,
    collapsed: false,
    onToggle: fn(),
    navigate: fn(),
    onNewList: fn(),
    onNewFolder: fn(),
    onMoveList: fn(),
    folderActions: storyFolderActions(fn),
    docs: sidebarDocs(fn),
  },
  parameters: { api: { folders: () => [], lists: () => [] } },
} satisfies Meta<typeof SpaceGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

/** WEB expanded: its folder, lists and collections, then its saved view. */
export const Expanded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByText("Website"));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "space", space: "WEB", list: undefined });
  },
};

export const Collapsed: Story = { args: { collapsed: true } };

/** Its board shown: the Archived toggle shows below the tree. */
export const Open: Story = { args: { route: { ...route, view: "space", space: "WEB" }, boardActive: true } };
