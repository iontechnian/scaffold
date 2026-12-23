import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { AddSubtask } from "./AddSubtask";

const meta = {
  title: "Task drawer/AddSubtask",
  component: AddSubtask,
  args: { onAdd: fn(async () => {}) },
} satisfies Meta<typeof AddSubtask>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Enter adds the trimmed title and clears the field. */
export const Add: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const input = canvas.getByPlaceholderText("Add subtask");
    await userEvent.type(input, "  Email template {Enter}");
    await expect(args.onAdd).toHaveBeenCalledWith("Email template");
    await expect(input).toHaveValue("");
  },
};

/** A blank title adds nothing. */
export const Blank: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByPlaceholderText("Add subtask"), "   {Enter}");
    await expect(args.onAdd).not.toHaveBeenCalled();
  },
};
