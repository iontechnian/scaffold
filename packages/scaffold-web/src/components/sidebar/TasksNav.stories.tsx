import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import type { Route } from "../../route";
import { collections, needsReview, overview, sidebarDocs, storyFolderActions, view, resetSidebarCollapse } from "../../stories/fixtures";
import { TasksNav } from "./TasksNav";

const route: Route = { view: "all", mode: "board", filters: defaultFilters() };

const meta = {
  title: "Sidebar/TasksNav",
  // Folders and spaces start expanded, whatever an earlier story collapsed (kept in localStorage).
  beforeEach: resetSidebarCollapse,
  component: TasksNav,
  parameters: { layout: "fullscreen", api: { folders: () => [], lists: () => [] } },
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260, minHeight: "100vh" }}><Story /></aside>],
  args: {
    overview: overview(),
    route,
    navigate: fn(),
    onNewSpace: fn(),
    onNewList: fn(),
    onNewFolder: fn(),
    onMoveList: fn(),
    folderActions: storyFolderActions(fn),
    views: [view({ name: "Urgent everywhere", space: null }), needsReview],
    onOpenView: fn(),
    onRenameView: fn(),
    onDeleteView: fn(),
    collections,
    docs: sidebarDocs(fn),
  },
} satisfies Meta<typeof TasksNav>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The task views and All docs, instance-wide saved views, WEB with its tree, and the collection in no space. */
export const AllTasks: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /My tasks/ }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "mine", space: undefined, list: undefined });
  },
};

/** A list of WEB is open. */
export const ListOpen: Story = { args: { route: { ...route, view: "space", space: "WEB", list: "lst_frontend" } } };

/** A saved view is open. */
export const SavedViewOpen: Story = { args: { route: { ...route, saved: needsReview.id } } };

/** No spaces yet: only New space. */
export const NoSpaces: Story = { args: { overview: overview({ spaces: [] }), views: [], collections: [] } };

/** Before the overview and collections load. */
export const Loading: Story = { args: { overview: null, collections: null } };
