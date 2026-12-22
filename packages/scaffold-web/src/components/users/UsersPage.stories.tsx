import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { overview, user, users } from "../../stories/fixtures";
import { UsersPage } from "./UsersPage";

const admin = overview().you;

// The changes as spies, so a story can check what was sent; cleared before each story.
const createUser = fn((input: { id: string; display_name?: string; role?: "admin" | "member" }) => user({ id: input.id, display_name: input.display_name ?? null, role: input.role ?? "member", last_seen_at: null }));
const resetPassword = fn((id: string, _input: { password: string }) => user({ id }));
const disableUser = fn((id: string) => user({ id, disabled: true }));

const meta = {
  title: "Users/UsersPage",
  component: UsersPage,
  parameters: {
    api: {
      users: () => users,
      createUser,
      resetPassword,
      disableUser,
      enableUser: (id: string) => user({ id }),
    },
  },
  args: { you: admin, tick: 0, onAuthRequired: fn() },
  beforeEach: () => {
    for (const spy of [createUser, resetPassword, disableUser]) spy.mockClear();
  },
} satisfies Meta<typeof UsersPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An admin's list: themselves (no actions on their own row), active users, one who never signed in, and a disabled one. */
export const List: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findAllByTestId("user-row")).toHaveLength(4);
    await expect(canvas.getByRole("button", { name: "Enable" })).toBeVisible();
  },
};

export const Loading: Story = { parameters: { api: { users: () => pending() } } };

export const Empty: Story = { parameters: { api: { users: () => [] } } };

/** The list couldn't be read: the server's message and hint, and no list. */
export const LoadFailed: Story = {
  name: "Load failed",
  parameters: { api: { users: () => Promise.reject(new ApiError("Listing users is admin-only.", "Ask an admin, or use `scaffold user list` on the server.", undefined, "FORBIDDEN")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toHaveTextContent("admin-only");
  },
};

/** A member (or an agent) who opens the screen by its URL: no form, no list. */
export const NotAnAdmin: Story = { name: "Not an admin", args: { you: { ...admin, role: "member" } } };

/** Adding a user sends the form to `api.createUser`, then rereads the list. */
export const AddsUser: Story = {
  name: "Adds a user",
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "dana");
    await userEvent.type(canvas.getByLabelText("Name (optional)"), "Dana");
    await userEvent.type(canvas.getByLabelText("First password"), "first-password");
    await userEvent.click(canvas.getByRole("button", { name: "Add user" }));
    await waitFor(() => expect(createUser).toHaveBeenCalledWith({ id: "dana", display_name: "Dana", role: "member", password: "first-password" }));
    await waitFor(() => expect(canvas.getByLabelText("Username")).toHaveValue(""));
  },
};

/** A refused create (the username is taken) shows why and keeps what was typed. */
export const AddRefused: Story = {
  name: "Add refused",
  parameters: { api: { createUser: () => Promise.reject(new ApiError('User "alice" already exists.', "Reset their password instead (PUT /api/users/:id/password, `scaffold user reset-password`).", undefined, "CONFLICT")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "alice");
    await userEvent.type(canvas.getByLabelText("First password"), "first-password");
    await userEvent.click(canvas.getByRole("button", { name: "Add user" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("already exists");
    await expect(canvas.getByLabelText("Username")).toHaveValue("alice");
  },
};

/** Disable asks again, naming what it does, before it calls `api.disableUser`. */
export const DisablesUser: Story = {
  name: "Disables a user",
  play: async ({ canvas, userEvent }) => {
    const [first] = await canvas.findAllByRole("button", { name: "Disable" });
    await userEvent.click(first!);
    await userEvent.click(canvas.getByRole("button", { name: "Disable and revoke their tokens" }));
    await waitFor(() => expect(disableUser).toHaveBeenCalledWith("alice"));
  },
};

/** Reset password opens a dialog; the new password goes to `api.resetPassword`. */
export const ResetsPassword: Story = {
  name: "Resets a password",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Reset password for Alice Smith" }));
    await userEvent.type(canvas.getByLabelText("New password"), "new-password");
    await userEvent.click(canvas.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(resetPassword).toHaveBeenCalledWith("alice", { password: "new-password" }));
    await waitFor(() => expect(canvas.queryByRole("form", { name: "Reset Alice Smith's password" })).toBeNull());
  },
};
