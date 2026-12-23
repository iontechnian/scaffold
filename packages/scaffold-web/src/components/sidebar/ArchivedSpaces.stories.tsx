import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import { overview, space } from "../../stories/fixtures";
import { ArchivedSpaces } from "./ArchivedSpaces";

const meta = {
  title: "Sidebar/ArchivedSpaces",
  component: ArchivedSpaces,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: { overview: overview(), route: { view: "all", mode: "board", filters: defaultFilters() }, navigate: fn() },
  parameters: { api: { spaces: () => [space(), space({ id: "spc_old", key: "OLD", name: "Old site", archived: true })] } },
} satisfies Meta<typeof ArchivedSpaces>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** Opened: each archived space opens its settings, where it can be unarchived. */
export const Open: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived spaces" }));
    await userEvent.click(await canvas.findByRole("button", { name: "OLD · Old site" }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "settings", space: "OLD", list: undefined });
  },
};

export const NoneArchived: Story = {
  parameters: { api: { spaces: () => [space()] } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived spaces" }));
    await expect(await canvas.findByText("None")).toBeVisible();
  },
};
