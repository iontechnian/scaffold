import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { field } from "../../stories/fixtures";
import { FieldRow } from "./FieldRow";

const meta = {
  title: "Space settings/FieldRow",
  component: FieldRow,
  decorators: [(Story) => <div className="settings"><div className="status-rows"><Story /></div></div>],
  args: { field: field({ name: "Effort", type: "number", description: "Story points, 1 to 8." }), busy: false, first: false, last: false, onUpdate: fn(async () => true), onMove: fn() },
} satisfies Meta<typeof FieldRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NumberField: Story = {};

/** A select field edits its options under the name. */
export const Select: Story = { args: { field: field({ name: "Area", type: "select", options: ["UI", "API", "Infra"] }), first: true } };

/** An archived field offers Restore and hides its options. */
export const Archived: Story = {
  args: { field: field({ name: "Legacy", type: "select", options: ["A", "B"], archived: true }), last: true },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Restore" }));
    await expect(args.onUpdate).toHaveBeenCalledWith({ archived: false });
  },
};

export const Archive: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByTitle('Archive "Effort" (values are kept)'));
    await expect(args.onUpdate).toHaveBeenCalledWith({ archived: true });
  },
};
