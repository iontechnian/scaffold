import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { status, statuses } from "../../stories/fixtures";
import { StatusRow } from "./StatusRow";

const meta = {
  title: "Space settings/StatusRow",
  component: StatusRow,
  decorators: [(Story) => <div className="settings"><div className="status-rows"><Story /></div></div>],
  args: { status: statuses[2]!, busy: false, first: false, last: false, onUpdate: fn(async () => true), onMove: fn(), onDelete: fn() },
} satisfies Meta<typeof StatusRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = {};

/** The first row can't move up. */
export const First: Story = { args: { status: statuses[0]!, first: true } };

export const WithDescription: Story = { args: { status: status({ name: "In Review", category: "review", color: "#a855f7", description: "Only people move tasks out of review." }) } };

/** No colour of its own: the picker shows its category's. */
export const CategoryColour: Story = { args: { status: status({ name: "Blocked", category: "todo" }) } };

/** A rename saves on blur. */
export const Rename: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const name = canvas.getByLabelText("Status name");
    await userEvent.clear(name);
    await userEvent.type(name, "Doing{Enter}");
    await expect(args.onUpdate).toHaveBeenCalledWith({ name: "Doing" });
  },
};

export const Busy: Story = { args: { busy: true } };
