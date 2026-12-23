import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { NewStatus } from "./NewStatus";

const meta = {
  title: "Space settings/NewStatus",
  component: NewStatus,
  args: { busy: false, onAdd: fn(async () => true) },
} satisfies Meta<typeof NewStatus>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Add status" })).toBeDisabled();
  },
};

/** A name and a category add the status, and the box empties for the next one. */
export const AddOne: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByPlaceholderText("New status name"), "Blocked");
    await userEvent.selectOptions(canvas.getByLabelText("Category for new status"), "todo");
    await userEvent.click(canvas.getByRole("button", { name: "Add status" }));
    await expect(args.onAdd).toHaveBeenCalledWith({ name: "Blocked", category: "todo" });
    await expect(canvas.getByPlaceholderText("New status name")).toHaveValue("");
  },
};

export const Busy: Story = { args: { busy: true } };
