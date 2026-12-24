import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { cliLogin, overview } from "../../stories/fixtures";
import { CliLoginPage } from "./CliLoginPage";

const sam = overview().you;

const meta = {
  title: "CLI sign-in/CliLoginPage",
  component: CliLoginPage,
  parameters: {
    layout: "fullscreen",
    api: {
      cliLogin: () => cliLogin(),
      approveCliLogin: () => cliLogin({ status: "approved", decided_by: "sam" }),
      denyCliLogin: () => cliLogin({ status: "denied", decided_by: "sam" }),
    },
  },
  decorators: [(Story) => <main className="main"><Story /></main>],
  args: { you: sam, code: "BDFG-HJKL", onAuthRequired: fn() },
} satisfies Meta<typeof CliLoginPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A waiting sign-in, for an admin. */
export const Pending: Story = {};

/** Approving says to go back to the terminal; the token never shows here. */
export const Approve: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Approve" }));
    await expect(await canvas.findByText(/You approved this sign-in\. Go back to your terminal/)).toBeVisible();
  },
};

/** Denying tells the CLI gets nothing. */
export const Deny: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Deny" }));
    await expect(await canvas.findByText(/You denied this sign-in\. The CLI gets no token\./)).toBeVisible();
  },
};

/** An expired or unknown code: the server's message and hint. */
export const Expired: Story = {
  parameters: { api: { cliLogin: () => Promise.reject(new ApiError("There is no CLI sign-in BDFG-HJKL waiting.", "It may have expired (they last 10 minutes) or been collected already. Run `scaffold login <url>` again for a new code.", undefined, "NOT_FOUND")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/There is no CLI sign-in BDFG-HJKL waiting/)).toBeVisible();
  },
};

/** Someone else already decided it (a reload after approving shows the same). */
export const AlreadyApproved: Story = { parameters: { api: { cliLogin: () => cliLogin({ status: "approved", decided_by: "mia" }) } } };

/** An agent or persona connection can't approve. */
export const Agent: Story = { args: { you: { ...sam, id: "sam-claude", kind: "agent" } } };

/** Loading. */
export const Loading: Story = { parameters: { api: { cliLogin: () => pending() } } };
