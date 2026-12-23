import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { statuses } from "../../stories/fixtures";
import { DeleteStatusDialog } from "./DeleteStatusDialog";

const inReview = statuses[3]!;

const meta = {
  title: "Space settings/DeleteStatusDialog",
  component: DeleteStatusDialog,
  parameters: { layout: "fullscreen" },
  args: { status: inReview, count: 3, others: statuses.filter((s) => s.id !== inReview.id), onClose: fn(), onConfirm: fn(async () => {}) },
} satisfies Meta<typeof DeleteStatusDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three tasks to move; another status of the same category is picked first when there is one. */
export const SeveralTasks: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText(/3 tasks are in this status/)).toBeVisible();
    await userEvent.selectOptions(canvas.getByLabelText("Move tasks to"), "sts_done");
    await userEvent.click(canvas.getByRole("button", { name: "Move tasks and delete" }));
    await expect(args.onConfirm).toHaveBeenCalledWith("sts_done");
  },
};

export const OneTask: Story = { args: { count: 1 } };
