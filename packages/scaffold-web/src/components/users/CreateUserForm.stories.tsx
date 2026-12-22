import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { CreateUserForm } from "./CreateUserForm";

const meta = {
  title: "Users/CreateUserForm",
  component: CreateUserForm,
  args: { busy: false, onCreate: fn(async () => true) },
} satisfies Meta<typeof CreateUserForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Add user waits for a username and a password. */
export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Add user" })).toBeDisabled();
  },
};

/** An admin, with a name: sent as typed, then the form clears. */
export const AddsAdmin: Story = {
  name: "Adds an admin",
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Username"), " dana ");
    await userEvent.selectOptions(canvas.getByLabelText("Role"), "admin");
    await userEvent.type(canvas.getByLabelText("First password"), "first-password");
    await userEvent.click(canvas.getByRole("button", { name: "Add user" }));
    await expect(args.onCreate).toHaveBeenCalledWith({ id: "dana", display_name: undefined, role: "admin", password: "first-password" });
    await waitFor(() => expect(canvas.getByLabelText("Username")).toHaveValue(""));
  },
};

/** A refused create (`onCreate` answers false) keeps what was typed. */
export const Refused: Story = {
  args: { onCreate: fn(async () => false) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "alice");
    await userEvent.type(canvas.getByLabelText("First password"), "short");
    await userEvent.click(canvas.getByRole("button", { name: "Add user" }));
    await expect(canvas.getByLabelText("Username")).toHaveValue("alice");
  },
};

export const Busy: Story = { args: { busy: true } };
