import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { list, releaseFolder } from "../../stories/fixtures";
import { ListMenu } from "./ListMenu";

const frontend = list({ name: "Frontend" });

const meta = {
  title: "Sidebar/ListMenu",
  component: ListMenu,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260, minHeight: 160 }}><div className="nav-item list has-menu"><Story /></div></aside>],
  args: { list: frontend, targets: [releaseFolder], onMove: fn(), onSetMilestone: fn() },
} satisfies Meta<typeof ListMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A plain list outside folders: make it a milestone or move it into one. */
export const PlainList: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByLabelText("Actions for list Frontend"));
    await userEvent.click(canvas.getByRole("menuitem", { name: "Move to Release 1" }));
    await expect(args.onMove).toHaveBeenCalledWith(frontend, releaseFolder.id);
  },
};

/** A milestone in a folder: make it a plain list again or move it out. */
export const MilestoneInFolder: Story = {
  args: { list: releaseFolder.lists[0]!, targets: [] },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByLabelText("Actions for list Beta"));
    await expect(canvas.getByRole("menuitem", { name: "Make plain list" })).toBeVisible();
    await expect(canvas.getByRole("menuitem", { name: "Move out of Release 1" })).toBeVisible();
  },
};
