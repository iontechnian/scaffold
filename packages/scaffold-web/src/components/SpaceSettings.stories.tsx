import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError, pending } from "../stories/api-stub";
import { githubConnection, notConnected, noSpaceRepo, overview, playbooks, processSettings, space, spaceRepo } from "../stories/fixtures";
import { SpaceSettings } from "./SpaceSettings";

const meta = {
  title: "Space settings/SpaceSettings",
  component: SpaceSettings,
  args: { spaceKey: "WEB", tick: 0, admin: true, you: overview().you, onChanged: fn(), onAuthRequired: fn() },
  parameters: {
    // `space` and `listFields` come from the defaults; the sections' own reads are answered here.
    api: {
      processSettings: () => processSettings(),
      playbooks: () => playbooks(),
      playbookHistory: (name: string) => ({ name, space: "WEB", versions: [] }),
      spaceRepo: () => spaceRepo(),
      githubConnection: () => githubConnection(),
      updateSpace: (key: string, patch: { archived?: boolean }) => space({ key, ...patch }),
    },
  },
} satisfies Meta<typeof SpaceSettings>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An admin's view: the space, its statuses and fields, its process with playbooks, its repo, and archiving. */
export const Admin: Story = {};

/** A member sees the process switches but not the playbooks. */
export const Member: Story = { args: { admin: false, you: { ...overview().you, role: "member" } } };

/** Archiving saves through `api.updateSpace` and tells the workspace to refresh. */
export const Archive: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Archive WEB/ }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
    await expect(await canvas.findByRole("button", { name: "Unarchive" })).toBeVisible();
  },
};

/** An archived space offers Unarchive instead of the archive section. */
export const Archived: Story = { parameters: { api: { space: () => space({ archived: true }) } } };

/** GitHub isn't connected: the repo section says so. */
export const GitHubNotConnected: Story = { parameters: { api: { githubConnection: () => notConnected, spaceRepo: () => noSpaceRepo } } };

export const Loading: Story = { parameters: { api: { space: () => pending() } } };

/** A space that can't be read shows the error, with its hint, instead of the settings. */
export const LoadFails: Story = {
  parameters: { api: { space: () => Promise.reject(new ApiError("Space NOPE not found.", "Call get_overview for the space keys.")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Space NOPE not found. Call get_overview for the space keys.")).toBeVisible();
  },
};
