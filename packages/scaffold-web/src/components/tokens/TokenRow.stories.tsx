import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { accessTokens, revokedToken } from "../../stories/fixtures";
import { TokenRow } from "./TokenRow";

const meta = {
  title: "Tokens/TokenRow",
  component: TokenRow,
  decorators: [(Story) => <div className="settings tokens"><div className="token-rows"><Story /></div></div>],
  args: { token: accessTokens[1]!, me: "sam", busy: false, onRevoke: fn() },
} satisfies Meta<typeof TokenRow>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An agent token that works for you. */
export const YourAgent: Story = {};

/** Your own token: revoking it may sign you out, so the confirm says so. */
export const Yours: Story = {
  args: { token: accessTokens[0]! },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Revoke" }));
    await userEvent.click(canvas.getByRole("button", { name: "Revoke (may sign you out)" }));
    await expect(args.onRevoke).toHaveBeenCalledWith("tok_sam");
  },
};

export const NeverUsed: Story = { args: { token: accessTokens[2]! } };

export const Revoked: Story = { args: { token: revokedToken } };
