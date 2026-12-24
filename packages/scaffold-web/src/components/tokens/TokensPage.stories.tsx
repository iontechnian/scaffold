import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { accessTokens, createdToken, overview, revokedToken } from "../../stories/fixtures";
import { TokensPage } from "./TokensPage";

const sam = overview().you;
const mine = accessTokens.slice(0, 2);

const meta = {
  title: "Tokens/TokensPage",
  component: TokensPage,
  parameters: {
    layout: "fullscreen",
    api: {
      tokens: ({ all, revoked }: { all?: boolean; revoked?: boolean } = {}) => [...(all ? accessTokens : mine), ...(revoked ? [revokedToken] : [])],
      createAgentToken: () => createdToken(),
      issueToken: () => createdToken({ actor: "ci-bot", owner: null }),
      createCliToken: () => createdToken({ actor: "sam", actor_kind: "human", owner: null, role: "admin", label: "work laptop" }),
      revokeToken: (id: string) => ({ ...accessTokens.find((t) => t.id === id)!, revoked_at: new Date().toISOString() }),
    },
  },
  decorators: [(Story) => <main className="main"><Story /></main>],
  args: { you: sam, tick: 0, onAuthRequired: fn() },
} satisfies Meta<typeof TokensPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An admin: the Claude Code form, issuing a token for anyone, and the tokens with "Everyone's". */
export const Admin: Story = {};

/** A member sees only their own tokens and their agents'. */
export const Member: Story = { args: { you: { ...sam, role: "member" } } };

/** Creating a token shows its secret once. */
export const CreateToken: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Create token" }));
    await expect(await canvas.findByTestId("token-secret")).toHaveTextContent("scf_story_secret");
  },
};

/** A CLI token (PLAT-26) is your own: the dialog shows the `scaffold login` to paste it into. */
export const CreateCliToken: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Create CLI token/ }));
    await expect(await canvas.findByTestId("token-secret")).toHaveTextContent("scf_story_secret");
    await expect(await canvas.findByText(/^scaffold login http.* --token$/)).toBeVisible();
  },
};

/** Connected as an agent: tokens are for people signed in as themselves. */
export const AsAgent: Story = { args: { you: { ...sam, id: "claude-code", kind: "agent" } } };

export const NoTokens: Story = { parameters: { api: { tokens: () => [] } } };

export const Loading: Story = { parameters: { api: { tokens: () => pending() } } };

export const LoadFails: Story = {
  parameters: { api: { tokens: () => Promise.reject(new ApiError("Couldn't list tokens.", "Try again in a moment.")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Couldn't list tokens. Try again in a moment.")).toBeVisible();
  },
};
