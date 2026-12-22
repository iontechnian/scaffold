import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { QuickAdd } from "./QuickAdd";

const meta = {
  title: "Tasks/QuickAdd",
  component: QuickAdd,
  args: { placeholder: "New task in Frontend…", onAdd: fn(async () => {}) },
} satisfies Meta<typeof QuickAdd>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

/** Enter adds the trimmed title and clears the box. */
export const AddsATask: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const input = canvas.getByPlaceholderText("New task in Frontend…");
    await userEvent.type(input, "  Fix the footer links {Enter}");
    await waitFor(() => expect(args.onAdd).toHaveBeenCalledWith("Fix the footer links"));
    await waitFor(() => expect(input).toHaveValue(""));
  },
};

/** While the task is being created the box is disabled, keeping the title. */
export const Adding: Story = {
  args: { onAdd: fn(() => new Promise<void>(() => {})) },
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByPlaceholderText("New task in Frontend…");
    await userEvent.type(input, "Fix the footer links{Enter}");
    await waitFor(() => expect(input).toBeDisabled());
    await expect(input).toHaveValue("Fix the footer links");
  },
};
