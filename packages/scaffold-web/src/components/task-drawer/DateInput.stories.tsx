import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { DateInput } from "./DateInput";

const meta = {
  title: "Task drawer/DateInput",
  component: DateInput,
  args: { value: "2026-12-20T00:00:00.000Z", label: "Due date", onSave: fn() },
} satisfies Meta<typeof DateInput>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithDate: Story = {};

/** No date yet. */
export const Empty: Story = { args: { value: null } };

/** Clearing the date saves null. */
export const Clear: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.clear(canvas.getByLabelText("Due date"));
    await expect(args.onSave).toHaveBeenCalledWith(null);
  },
};
