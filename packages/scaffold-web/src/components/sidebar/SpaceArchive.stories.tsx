import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { folder, list, space, storyFolderActions } from "../../stories/fixtures";
import { SpaceArchive } from "./SpaceArchive";

const oldReleases = folder({ name: "Old releases", description: "Shipped", lists: [list({ name: "Alpha" })] });
const alpha = list({ name: "Alpha", folder: { id: oldReleases.id, name: oldReleases.name } });
const spikes = list({ name: "Spikes" });

const meta = {
  title: "Sidebar/SpaceArchive",
  component: SpaceArchive,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: { space: space(), actions: storyFolderActions(fn) },
  parameters: { api: { folders: () => [oldReleases], lists: () => [alpha, spikes] } },
} satisfies Meta<typeof SpaceArchive>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** Opened: an archived folder, a list inside it (restoring moves it out) and a list in the space. */
export const Open: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Archived folders and lists/ }));
    await userEvent.click(await canvas.findByLabelText("Restore list Alpha and move it out of archived folder Old releases"));
    await expect(args.actions.restoreList).toHaveBeenCalledWith(alpha, true);
  },
};

/** Nothing archived. */
export const None: Story = {
  parameters: { api: { folders: () => [], lists: () => [] } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Archived folders and lists/ }));
    await expect(await canvas.findByText("None")).toBeVisible();
  },
};
