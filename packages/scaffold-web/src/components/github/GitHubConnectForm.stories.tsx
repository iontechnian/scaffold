import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { GitHubConnectForm } from "./GitHubConnectForm";

const meta = {
  title: "GitHub/ConnectForm",
  component: GitHubConnectForm,
  args: { reconnect: false, busy: false, onConnect: fn(async () => true) },
} satisfies Meta<typeof GitHubConnectForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Connect: Story = {};
export const Replace: Story = { args: { reconnect: true } };
export const Checking: Story = { args: { busy: true } };
