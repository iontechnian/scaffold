import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { taskDetail } from "../../stories/fixtures";
import { EditableMarkdown } from "./EditableMarkdown";

const meta = {
  title: "Task drawer/EditableMarkdown",
  component: EditableMarkdown,
  args: { value: taskDetail().description!, onSave: fn() },
} satisfies Meta<typeof EditableMarkdown>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The description rendered; a click opens the editor. */
export const View: Story = {};

export const Empty: Story = { args: { value: "" } };

/** Edit, change and save hands the new text back. */
export const EditAndSave: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    const editor = canvas.getByRole("textbox");
    await userEvent.clear(editor);
    await userEvent.type(editor, "Sign in by email link.");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(args.onSave).toHaveBeenCalledWith("Sign in by email link.");
    await expect(canvas.queryByRole("textbox")).toBeNull();
  },
};

/** Cancel closes the editor without saving. */
export const Cancel: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await userEvent.type(canvas.getByRole("textbox"), " more");
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(args.onSave).not.toHaveBeenCalled();
  },
};
