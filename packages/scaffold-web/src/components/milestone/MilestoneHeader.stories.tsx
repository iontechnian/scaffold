import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, waitFor } from "storybook/test";
import { ApiError } from "../../stories/api-stub";
import { attachmentDTO, attachments, list, releaseFolder } from "../../stories/fixtures";
import { MilestoneHeader } from "./MilestoneHeader";

const beta = releaseFolder.lists[0]!;
const subject = `list://${beta.id}`;

const meta = {
  title: "Tasks/Milestone/Header",
  component: MilestoneHeader,
  args: { list: { ...beta, description: "The first release open to **beta testers**." }, tick: 0, onChanged: fn() },
  parameters: {
    api: {
      attachments: () => attachments.slice(1, 3).map((a) => attachmentDTO(a, subject)),
      updateList: (id: string) => ({ ...beta, id }),
    },
  },
} satisfies Meta<typeof MilestoneHeader>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Closed: name, due date and progress. */
export const Closed: Story = {};

/** Opened: due date, description and attachments to edit. */
export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Beta/ }));
    await expect(await canvas.findByText("Authentication")).toBeVisible();
  },
};

export const Overdue: Story = { args: { list: { ...beta, due_at: "2020-01-10T00:00:00.000Z" } } };

export const NoDueDate: Story = { args: { list: list({ name: "Someday", milestone: true, progress: { done: 0, total: 2 } }) } };

/** A save the server refuses shows its message and hint above the panel. */
export const SaveFails: Story = {
  parameters: { api: { updateList: () => Promise.reject(new ApiError("List lst_beta was changed by someone else.", "Reload and try again.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Beta/ }));
    fireEvent.change(await canvas.findByLabelText("Milestone due date"), { target: { value: "2026-12-31" } });
    await waitFor(() => expect(canvas.getByText(/changed by someone else/)).toBeVisible());
    await expect(args.onChanged).not.toHaveBeenCalled();
  },
};
