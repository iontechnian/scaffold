import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { githubConnection, lockedConnection } from "../../stories/fixtures";
import { GitHubConnectionCard } from "./GitHubConnectionCard";

const meta = {
  title: "GitHub/ConnectionCard",
  component: GitHubConnectionCard,
  args: { connection: githubConnection(), busy: false, onDisconnect: fn(async () => true) },
} satisfies Meta<typeof GitHubConnectionCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FineGrained: Story = {};
export const ClassicToken: Story = { args: { connection: githubConnection({ scopes: ["repo", "read:org"], expires_at: null }) } };
export const Locked: Story = { args: { connection: lockedConnection } };
export const Expired: Story = {
  args: {
    connection: githubConnection({ status: "expired", expires_at: "2026-11-01T00:00:00.000Z", status_reason: "The token expired at 2026-11-01T00:00:00.000Z. Create a new one on GitHub and connect again with a token below." }),
  },
};
