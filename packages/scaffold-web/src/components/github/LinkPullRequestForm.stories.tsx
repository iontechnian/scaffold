import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { LinkPullRequestForm } from "./LinkPullRequestForm";

const meta = {
  title: "GitHub/LinkPullRequestForm",
  component: LinkPullRequestForm,
  args: { repo: "acme/web", onLink: fn(async () => {}), onCancel: fn() },
  decorators: [(Story) => <div style={{ maxWidth: 520 }}>{Story()}</div>],
} satisfies Meta<typeof LinkPullRequestForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
/** A link that never answers: the form shows Linking… */
export const Linking: Story = { args: { onLink: fn(() => new Promise<void>(() => {})) } };
