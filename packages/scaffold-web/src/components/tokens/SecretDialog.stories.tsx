import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import type { CreatedToken } from "../../api/tokens";
import { SecretDialog } from "./SecretDialog";

const created = (patch: Partial<CreatedToken> = {}): CreatedToken => ({
  id: "tok_1",
  actor: "sam-claude",
  actor_kind: "agent",
  role: "member",
  owner: "sam",
  label: "laptop",
  created_at: new Date().toISOString(),
  last_used_at: null,
  revoked_at: null,
  token: "scf_story_secret_0123456789",
  ...patch,
});

const meta = {
  title: "Tokens/SecretDialog",
  component: SecretDialog,
  parameters: { layout: "fullscreen" },
  args: { created: created(), onClose: fn() },
} satisfies Meta<typeof SecretDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An agent token: the secret and a ready-to-paste `.mcp.json`. */
export const AgentToken: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId("token-secret")).toHaveTextContent("scf_story_secret");
  },
};

/** A human token is for scripts and the API; people sign in to the web app with a password (PLAT-17). */
export const HumanToken: Story = {
  args: { created: created({ actor: "alice", actor_kind: "human", owner: null, label: null }) },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText(/sign in to the web app with a username and password/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Done, I've copied it" }));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

/** Your own CLI token (PLAT-26): the `scaffold login` to paste it into. */
export const CliToken: Story = {
  args: { created: created({ actor: "sam", actor_kind: "human", owner: null }), me: "sam" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^scaffold login http.* --token$/)).toBeVisible();
    await expect(canvas.queryByText(/sign in to the web app with a username and password/)).toBeNull();
  },
};
