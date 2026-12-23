import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { CommentComposer } from "./CommentComposer";

const meta = {
  title: "Task drawer/CommentComposer",
  component: CommentComposer,
  args: { onPost: fn(async () => {}) },
} satisfies Meta<typeof CommentComposer>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Comment stays off until there's text. */
export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Comment" })).toBeDisabled();
  },
};

/** Posting a question sends its kind and clears the composer. */
export const PostQuestion: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const body = canvas.getByRole("textbox");
    await userEvent.type(body, "Should the link expire after an hour?");
    await userEvent.selectOptions(canvas.getByRole("combobox"), "question");
    await userEvent.click(canvas.getByRole("button", { name: "Comment" }));
    await expect(args.onPost).toHaveBeenCalledWith("Should the link expire after an hour?", "question");
    await expect(body).toHaveValue("");
  },
};
