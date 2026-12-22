import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { user, users } from "../../stories/fixtures";
import { UserRow } from "./UserRow";

const meta = {
  title: "Users/UserRow",
  component: UserRow,
  decorators: [(Story) => <div className="token-rows" style={{ maxWidth: 760 }}><Story /></div>],
  args: { user: users[1]!, me: "sam", busy: false, onResetPassword: fn(), onDisable: fn(), onEnable: fn() },
} satisfies Meta<typeof UserRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Active: Story = {};

/** Your own row: no Reset password or Disable (you change your password from the sidebar). */
export const You: Story = { args: { user: users[0]! } };

export const NeverSignedIn: Story = { name: "Never signed in", args: { user: users[2]! } };

/** A disabled user, with Enable. */
export const Disabled: Story = {
  args: { user: users[3]! },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Enable" }));
    await expect(args.onEnable).toHaveBeenCalledWith("carol");
  },
};

/** Disable asks again before it calls `onDisable`. */
export const ConfirmingDisable: Story = {
  name: "Confirming disable",
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Disable" }));
    await expect(args.onDisable).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Disable and revoke their tokens" }));
    await expect(args.onDisable).toHaveBeenCalledWith("alice");
  },
};

/** While another change runs, the actions wait. */
export const Busy: Story = {
  args: { busy: true, user: user({ id: "dana", role: "admin" }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Reset password for dana" })).toBeDisabled();
  },
};
