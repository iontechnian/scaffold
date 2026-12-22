import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { actors, checklistItems } from "../stories/fixtures";
import { Checklist } from "./Checklist";

const meta = {
  title: "Task drawer/Checklist",
  component: Checklist,
  args: { taskRef: "WEB-2", items: checklistItems, actors, onChanged: fn(), onError: fn() },
  parameters: { api: { editChecklist: (task: string) => ({ task, done: 2, total: 3, checklist: checklistItems.map((i) => (i.index <= 2 ? { ...i, checked: true } : i)) }) } },
} satisfies Meta<typeof Checklist>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Ticking an item saves it through `api.editChecklist` and tells the drawer to reload. */
export const Items: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("checkbox", { name: /Email template/ }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

export const Empty: Story = { args: { items: [] } };

/** A failed save reaches the drawer's error line. */
export const SaveFails: Story = {
  parameters: { api: { editChecklist: () => Promise.reject(new Error("The task changed.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("checkbox", { name: /Email template/ }));
    await waitFor(() => expect(args.onError).toHaveBeenCalledWith("The task changed."));
  },
};
