import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../filters";
import type { Route } from "../route";
import { overview } from "../stories/fixtures";
import { Sidebar } from "./Sidebar";

const route: Route = { view: "all", mode: "board", filters: defaultFilters() };

const meta = {
  title: "Sidebar/Sidebar",
  component: Sidebar,
  parameters: { layout: "fullscreen" },
  decorators: [(Story) => <div style={{ display: "flex", height: "100vh" }}><Story /></div>],
  args: {
    overview: overview(),
    route,
    navigate: fn(),
    onSignOut: fn(),
    // The open section's navigation (TasksNav in the app) has stories of its own; a stand-in here.
    children: <nav className="nav" aria-label="Tasks"><p className="muted small" style={{ padding: "0 12px" }}>The section's navigation (TasksNav)</p></nav>,
  },
} satisfies Meta<typeof Sidebar>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An admin signed in with a token: access tokens, GitHub, runners and sign out in the footer. */
export const Admin: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Access tokens" }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "tokens", task: undefined });
  },
};

/** A member: no GitHub screen. */
export const Member: Story = { args: { overview: overview({ you: { ...overview().you, role: "member" } }) } };

/** On the runners screen, its button shows as on. */
export const OnRunners: Story = { args: { route: { ...route, view: "runners" } } };

/** An agent acting for a person (`via`): no access tokens, and no sign out without a token session. */
export const AgentPersona: Story = {
  args: { onSignOut: undefined, overview: overview({ you: { id: "claude-code", kind: "agent", display_name: "Claude Code", role: "member", via: "sam", works_for: undefined } }) },
};

/** Before the overview loads: brand and sections only. */
export const Loading: Story = { args: { overview: null } };
