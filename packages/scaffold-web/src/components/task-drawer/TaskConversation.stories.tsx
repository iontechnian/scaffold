import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import type { CommentKind } from "../../api";
import { actors, comment, taskDetail } from "../../stories/fixtures";
import { TaskConversation } from "./TaskConversation";

const meta = {
  title: "Task drawer/TaskConversation",
  component: TaskConversation,
  args: { task: taskDetail(), actors: new Map(actors.map((a) => [a.id, a])), onChanged: fn() },
  parameters: { api: { addComment: (ref: string, body: string, kind: CommentKind) => comment({ task_ref: ref, body, kind }) } },
} satisfies Meta<typeof TaskConversation>;
export default meta;
type Story = StoryObj<typeof meta>;

/** WEB-2's comments: a question, an agent's progress via Sam, and a decision. */
export const Comments: Story = {};

/** The Activity tab: the task's recent activity, newest first. */
export const Activity: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Activity" }));
    await expect(await canvas.findByText(/moved WEB-2 from To Do to In Progress/)).toBeVisible();
  },
};

/** No comments yet. */
export const NoComments: Story = { args: { task: taskDetail({ comments: [] }) } };

/** Posting goes through `api.addComment`, then tells the drawer to reread. */
export const Post: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByRole("textbox"), "Looks good to me.");
    await userEvent.click(canvas.getByRole("button", { name: "Comment" }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};
