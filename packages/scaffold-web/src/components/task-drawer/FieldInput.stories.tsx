import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { field } from "../../stories/fixtures";
import { FieldInput } from "./FieldInput";

const meta = {
  title: "Task drawer/FieldInput",
  component: FieldInput,
  args: { field: field({ name: "Effort", type: "number", description: "Story points" }), value: 3, onSave: fn() },
} satisfies Meta<typeof FieldInput>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A number field saves a number on blur. */
export const NumberField: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const input = canvas.getByTitle("Story points");
    await userEvent.clear(input);
    await userEvent.type(input, "5{Enter}");
    await expect(args.onSave).toHaveBeenCalledWith(5);
  },
};

export const TextField: Story = { args: { field: field({ name: "Owner team", type: "text" }), value: "Growth" } };

/** An empty text field; emptying a field saves null. */
export const EmptyText: Story = { args: { field: field({ name: "Owner team", type: "text" }), value: undefined } };

/** A select field saves the option picked. */
export const SelectField: Story = {
  args: { field: field({ name: "Area", type: "select", options: ["UI", "API", "Infra"], description: "Where the work is" }), value: "UI" },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByTitle("Where the work is"), "API");
    await expect(args.onSave).toHaveBeenCalledWith("API");
  },
};

export const DateField: Story = { args: { field: field({ name: "Launch", type: "date" }), value: "2026-12-20" } };
