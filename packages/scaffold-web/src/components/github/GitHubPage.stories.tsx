import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ApiError, type GitHubConnectionDTO } from "../../api";
import type { GitHubConnectionClient } from "../../api/github";
import { githubConnection, lockedConnection, notConnected, overview } from "../../stories/fixtures";
import { GitHubPage } from "./GitHubPage";

/** A client without a server: reads `initial`, accepts any token but `bad`, and disconnects. */
function stubClient(initial: GitHubConnectionDTO, refuse?: ApiError): GitHubConnectionClient {
  return {
    githubConnection: async () => initial,
    connectGitHub: async (token) => {
      if (refuse) throw refuse;
      if (token === "bad") throw new ApiError("GitHub refused the token: Bad credentials.", "Check that you pasted the whole token, that it hasn't expired, and that it has the permissions listed.");
      return githubConnection({ token_last4: token.slice(-4) });
    },
    disconnectGitHub: async () => notConnected,
  };
}

const admin = overview().you;

const meta = {
  title: "GitHub/GitHubPage",
  component: GitHubPage,
  args: { you: admin, tick: 0, onAuthRequired: fn(), client: stubClient(githubConnection()) },
} satisfies Meta<typeof GitHubPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {};
export const NotConnected: Story = { args: { client: stubClient(notConnected) } };
export const Locked: Story = { args: { client: stubClient(lockedConnection) } };
export const MissingSecretKey: Story = {
  args: {
    client: stubClient(
      notConnected,
      new ApiError("Connecting GitHub needs SCAFFOLD_SECRET_KEY, the key secrets are encrypted with, and it isn't set.", "Generate one with `openssl rand -base64 32`, set it as SCAFFOLD_SECRET_KEY where the server runs (and for scaffold-admin), and restart.", undefined, "VALIDATION"),
    ),
  },
};
export const Member: Story = { args: { you: { ...admin, role: "member" } } };
