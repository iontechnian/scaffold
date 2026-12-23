import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError } from "../../../stories/api-stub";
import { WithdrawForm } from "./WithdrawForm";

const meta = {
  title: "Task drawer/Evidence/WithdrawForm",
  component: WithdrawForm,
  args: { onWithdraw: fn(async () => {}), onCancel: fn() },
} satisfies Meta<typeof WithdrawForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Withdraw stays off until there's a reason; submitting hands back the trimmed reason. */
export const Withdraw: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole("button", { name: "Withdraw" });
    await expect(button).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Reason for withdrawing"), " Wrong branch ");
    await userEvent.click(button);
    await expect(args.onWithdraw).toHaveBeenCalledWith("Wrong branch");
  },
};

/** The server's refusal shows in the form. */
export const Refused: Story = {
  args: { onWithdraw: fn(() => Promise.reject(new ApiError("Evidence evd_1 is already withdrawn.", "Reread the task to see its current evidence."))) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Reason for withdrawing"), "Wrong branch");
    await userEvent.click(canvas.getByRole("button", { name: "Withdraw" }));
    await expect(await canvas.findByText(/already withdrawn/)).toBeVisible();
  },
};

/** Esc cancels. */
export const Cancel: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Reason for withdrawing"), "{Escape}");
    await expect(args.onCancel).toHaveBeenCalled();
  },
};
