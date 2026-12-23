import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { AgentTokenForm } from "./AgentTokenForm";

const meta = {
  title: "Tokens/AgentTokenForm",
  component: AgentTokenForm,
  decorators: [(Story) => <div className="settings tokens"><Story /></div>],
  args: { me: "sam", isAdmin: false, busy: false, onCreate: fn(async () => true) },
} satisfies Meta<typeof AgentTokenForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A member: the agent id is suggested from theirs, and the token is a member's. */
export const Member: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByLabelText("Agent id")).toHaveValue("sam-claude");
    await userEvent.type(canvas.getByLabelText("Label (optional)"), "laptop");
    await userEvent.click(canvas.getByRole("button", { name: "Create token" }));
    await expect(args.onCreate).toHaveBeenCalledWith({ agent: "sam-claude", display_name: undefined, label: "laptop", role: "member" });
  },
};

/** An admin also picks the token's role. */
export const Admin: Story = { args: { isAdmin: true } };

export const Busy: Story = { args: { busy: true } };
