import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { cliLogin } from "../../stories/fixtures";
import { CliLoginRequest } from "./CliLoginRequest";

const meta = {
  title: "CLI sign-in/CliLoginRequest",
  component: CliLoginRequest,
  args: { request: cliLogin(), me: "mia", role: "member", busy: false, onApprove: fn(), onDeny: fn() },
} satisfies Meta<typeof CliLoginRequest>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A member approves a member token, labelled as the CLI suggested unless changed. */
export const Member: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByLabelText("Sign-in code")).toHaveTextContent("BDFG-HJKL");
    await expect(canvas.getByText(/from 203\.0\.113\.9/)).toBeVisible();
    await expect(canvas.queryByRole("combobox")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Approve" }));
    await expect(args.onApprove).toHaveBeenCalledWith({ label: "sams-laptop", role: "member" });
  },
};

/** An admin's token starts as admin and may be lowered to member. */
export const Admin: Story = {
  args: { me: "sam", role: "admin" },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByRole("combobox"), "member");
    await userEvent.clear(canvas.getByLabelText("Token label"));
    await userEvent.type(canvas.getByLabelText("Token label"), "work laptop");
    await userEvent.click(canvas.getByRole("button", { name: "Approve" }));
    await expect(args.onApprove).toHaveBeenCalledWith({ label: "work laptop", role: "member" });
  },
};

/** Deny sends nothing else. */
export const Deny: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Deny" }));
    await expect(args.onDeny).toHaveBeenCalled();
    await expect(args.onApprove).not.toHaveBeenCalled();
  },
};
