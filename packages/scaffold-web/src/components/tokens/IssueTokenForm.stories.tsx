import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { IssueTokenForm } from "./IssueTokenForm";

const meta = {
  title: "Tokens/IssueTokenForm",
  component: IssueTokenForm,
  decorators: [(Story) => <div className="settings tokens"><Story /></div>],
  args: { busy: false, onIssue: fn(async () => true) },
} satisfies Meta<typeof IssueTokenForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Issue token" })).toBeDisabled();
  },
};

/** An agent token can name the human it works for. */
export const AgentForSomeone: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Id"), "alice-claude");
    await userEvent.selectOptions(canvas.getByLabelText("Kind"), "agent");
    await userEvent.type(canvas.getByLabelText("Works for (optional)"), "alice");
    await userEvent.click(canvas.getByRole("button", { name: "Issue token" }));
    await expect(args.onIssue).toHaveBeenCalledWith({ actor: "alice-claude", kind: "agent", role: "member", for: "alice", display_name: undefined, label: undefined });
  },
};
