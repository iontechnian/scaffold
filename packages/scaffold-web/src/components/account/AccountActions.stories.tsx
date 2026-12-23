import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../../stories/api-stub";
import { AccountActions } from "./AccountActions";

const meta = {
  title: "Account/AccountActions",
  component: AccountActions,
  decorators: [(Story) => <span className="whoami-actions" style={{ display: "flex" }}><Story /></span>],
  args: { onSignOut: fn(async () => {}), onAuthRequired: fn(), onError: fn() },
} satisfies Meta<typeof AccountActions>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SignsOut: Story = {
  name: "Signs out",
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }));
    await expect(args.onSignOut).toHaveBeenCalled();
  },
};

/** A sign-out the server didn't take is reported, and the button can be pressed again. */
export const SignOutFailed: Story = {
  name: "Sign out failed",
  args: { onSignOut: fn(async () => Promise.reject(new ApiError("Service Unavailable"))) },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(args.onError).toHaveBeenCalledWith("Couldn't sign out: Service Unavailable"));
    await expect(canvas.getByRole("button", { name: "Sign out" })).toBeEnabled();
  },
};

/** Change password opens its dialog. */
export const OpensChangePassword: Story = {
  name: "Opens change password",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Change password" }));
    await expect(canvas.getByLabelText("Current password")).toBeVisible();
  },
};
