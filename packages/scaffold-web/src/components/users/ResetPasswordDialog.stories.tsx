import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../../stories/api-stub";
import { users } from "../../stories/fixtures";
import { ResetPasswordDialog } from "./ResetPasswordDialog";

const meta = {
  title: "Users/ResetPasswordDialog",
  component: ResetPasswordDialog,
  parameters: { layout: "fullscreen" },
  args: { user: users[1]!, onReset: fn(async () => {}), onClose: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof ResetPasswordDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Reset password" })).toBeDisabled();
  },
};

/** The new password goes to `onReset`; the dialog closes when it resolves. */
export const Resets: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("New password"), "new-password");
    await userEvent.click(canvas.getByRole("button", { name: "Reset password" }));
    await expect(args.onReset).toHaveBeenCalledWith("new-password");
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
  },
};

/** A refused password (too short) shows why, and the dialog stays open. */
export const Refused: Story = {
  args: { onReset: fn(async () => Promise.reject(new ApiError("The password is too short.", "Use at least 8 characters.", undefined, "VALIDATION"))) },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("New password"), "short");
    await userEvent.click(canvas.getByRole("button", { name: "Reset password" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("too short");
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};
