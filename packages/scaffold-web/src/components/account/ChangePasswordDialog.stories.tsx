import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { user } from "../../stories/fixtures";
import { ChangePasswordDialog } from "./ChangePasswordDialog";

const meta = {
  title: "Account/ChangePasswordDialog",
  component: ChangePasswordDialog,
  parameters: { layout: "fullscreen", api: { changePassword: () => user({ id: "sam" }) } },
  args: { onClose: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof ChangePasswordDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Change password" })).toBeDisabled();
  },
};

/** The new password typed twice differently: said so, and the button waits. */
export const Mismatch: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Current password"), "old-password");
    await userEvent.type(canvas.getByLabelText("New password"), "new-password");
    await userEvent.type(canvas.getByLabelText("New password again"), "new-passwrd");
    await expect(canvas.getByText("The new passwords don't match.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Change password" })).toBeDisabled();
  },
};

/** Changed: the dialog says the other sessions are signed out, and Done closes it. */
export const Changed: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Current password"), "old-password");
    await userEvent.type(canvas.getByLabelText("New password"), "new-password");
    await userEvent.type(canvas.getByLabelText("New password again"), "new-password");
    await userEvent.click(canvas.getByRole("button", { name: "Change password" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("other sessions are signed out");
    await userEvent.click(canvas.getByRole("button", { name: "Done" }));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

export const Saving: Story = {
  parameters: { api: { changePassword: () => pending() } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Current password"), "old-password");
    await userEvent.type(canvas.getByLabelText("New password"), "new-password");
    await userEvent.type(canvas.getByLabelText("New password again"), "new-password");
    await userEvent.click(canvas.getByRole("button", { name: "Change password" }));
    await expect(canvas.getByRole("button", { name: "Change password" })).toBeDisabled();
  },
};

/** A wrong current password: the server's message and hint. */
export const WrongPassword: Story = {
  name: "Wrong current password",
  parameters: { api: { changePassword: () => Promise.reject(new ApiError("The current password is wrong.", "Enter the password you signed in with; if you forgot it, ask an admin to reset it.", undefined, "FORBIDDEN")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Current password"), "nope");
    await userEvent.type(canvas.getByLabelText("New password"), "new-password");
    await userEvent.type(canvas.getByLabelText("New password again"), "new-password");
    await userEvent.click(canvas.getByRole("button", { name: "Change password" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("The current password is wrong.");
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};
