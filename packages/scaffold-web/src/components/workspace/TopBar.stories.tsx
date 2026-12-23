import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import type { Route } from "../../route";
import { needsReview, space } from "../../stories/fixtures";
import { TopBar } from "./TopBar";

const route: Route = { view: "space", space: "WEB", mode: "board", filters: defaultFilters() };

const meta = {
  title: "Workspace/TopBar",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  decorators: [(Story) => <main className="main"><Story /></main>],
  args: {
    route,
    space: space(),
    list: undefined,
    activeView: undefined,
    viewModified: false,
    loading: false,
    search: "",
    onSearch: fn(),
    showSubtasks: false,
    onShowSubtasks: fn(),
    navigate: fn(),
  },
} satisfies Meta<typeof TopBar>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A space's board: search, the subtasks toggle and the board/list switch. */
export const SpaceBoard: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "List" }));
    await expect(args.navigate).toHaveBeenCalledWith({ mode: "list" });
  },
};

export const OneList: Story = { args: { route: { ...route, list: "lst_frontend", mode: "list" }, list: space().lists[0], showSubtasks: true, search: "upload" } };

export const AllTasks: Story = { args: { route: { ...route, view: "all", space: undefined }, space: undefined, loading: true } };

/** A saved view whose filters were changed since. */
export const SavedViewEdited: Story = { args: { route: { ...route, view: "all", space: undefined, saved: needsReview.id }, space: undefined, activeView: needsReview, viewModified: true } };

/** Space settings: only Back to board. */
export const Settings: Story = {
  args: { route: { ...route, view: "settings" } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Back to board" }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "space", list: undefined });
  },
};

export const Activity: Story = { args: { route: { ...route, view: "activity", space: undefined }, space: undefined } };
