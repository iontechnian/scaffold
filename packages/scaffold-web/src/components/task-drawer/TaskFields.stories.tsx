import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { field, space } from "../../stories/fixtures";
import { TaskFields } from "./TaskFields";

const meta = {
  title: "Task drawer/TaskFields",
  component: TaskFields,
  args: {
    fields: [...space().fields, field({ name: "Launch", type: "date", position: 2 })],
    values: { Effort: 3, Area: "UI" },
    onSave: fn(),
  },
} satisfies Meta<typeof TaskFields>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One input per field of the space; a change saves under the field's name. */
export const Fields: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByDisplayValue("UI"), "Infra");
    await expect(args.onSave).toHaveBeenCalledWith("Area", "Infra");
  },
};

/** A task with no values yet. */
export const NoValues: Story = { args: { values: undefined } };

/** Nothing renders when the space has no fields. */
export const NoFields: Story = { args: { fields: [] } };
