import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { EditableTitle } from "./EditableTitle";

const meta = {
  title: "Task drawer/EditableTitle",
  component: EditableTitle,
  args: { value: "Sign-in with magic link", onSave: fn() },
} satisfies Meta<typeof EditableTitle>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Enter saves the trimmed title (on blur). */
export const Rename: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const title = canvas.getByRole("textbox");
    await userEvent.clear(title);
    await userEvent.type(title, "Sign-in with a magic link {Enter}");
    await expect(args.onSave).toHaveBeenCalledWith("Sign-in with a magic link");
  },
};

/** An emptied title isn't saved. */
export const Cleared: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const title = canvas.getByRole("textbox");
    await userEvent.clear(title);
    await userEvent.type(title, "{Enter}");
    await expect(args.onSave).not.toHaveBeenCalled();
  },
};
