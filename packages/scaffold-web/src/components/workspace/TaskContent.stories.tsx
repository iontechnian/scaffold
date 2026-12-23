import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import type { Route } from "../../route";
import { githubConnection, overview, playbooks, processSettings, releaseFolder, space, spaceRepo, tasks } from "../../stories/fixtures";
import { TaskContent } from "./TaskContent";

const route: Route = { view: "space", space: "WEB", mode: "board", filters: defaultFilters() };

const meta = {
  title: "Workspace/TaskContent",
  component: TaskContent,
  parameters: {
    layout: "fullscreen",
    // Space settings' own reads, for the Settings story (the space and fields come from the defaults).
    api: {
      processSettings: () => processSettings(),
      playbooks: () => playbooks(),
      playbookHistory: (name: string) => ({ name, space: "WEB", versions: [] }),
      spaceRepo: () => spaceRepo(),
      githubConnection: () => githubConnection(),
      attachments: () => [],
    },
  },
  decorators: [(Story) => <main className="main"><Story /></main>],
  args: { route, overview: overview(), space: space(), tasks, tick: 0, refresh: fn(), onAuthRequired: fn(), onCreateSpace: fn(), openTask: fn(), moveTask: fn() },
} satisfies Meta<typeof TaskContent>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Board: Story = {};

export const List: Story = { args: { route: { ...route, mode: "list" } } };

/** A milestone list: its header above the board. */
export const MilestoneList: Story = {
  args: { route: { ...route, list: releaseFolder.lists[0]!.id }, tasks: tasks.slice(0, 4) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Milestone Beta" })).toBeVisible();
  },
};

export const Activity: Story = { args: { route: { ...route, view: "activity", space: undefined } } };

export const Settings: Story = { args: { route: { ...route, view: "settings" } } };

/** No spaces yet: the empty state offers creating one. */
export const NoSpaces: Story = {
  args: { overview: overview({ spaces: [] }), space: undefined, tasks: [] },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Create a space" }));
    await expect(args.onCreateSpace).toHaveBeenCalled();
  },
};
