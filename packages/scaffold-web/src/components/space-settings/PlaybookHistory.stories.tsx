import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import type { PlaybookVersionDTO } from "../../api";
import { pending } from "../../stories/api-stub";
import { playbooks } from "../../stories/fixtures";
import { PlaybookHistory } from "./PlaybookHistory";

const planning = playbooks().playbooks[0]!;

const version = (patch: Partial<PlaybookVersionDTO> & Pick<PlaybookVersionDTO, "id">): PlaybookVersionDTO => ({
  action: "playbook_updated",
  actor: "sam",
  via: null,
  summary: "Set planning for WEB",
  created_at: "2026-12-04T15:00:00.000Z",
  before: null,
  after: null,
  ...patch,
});

const versions: PlaybookVersionDTO[] = [
  version({ id: "act_3", before: "- One task per pull request.", after: planning.body }),
  version({ id: "act_2", action: "playbook_reset", actor: "alice", created_at: "2026-12-02T09:00:00.000Z", before: "- Plan in milestones.", after: "- One task per pull request." }),
  version({ id: "act_1", actor: "claude-code", created_at: "2026-11-30T09:00:00.000Z", before: "", after: "- Plan in milestones." }),
];

const meta = {
  title: "Space settings/PlaybookHistory",
  component: PlaybookHistory,
  decorators: [(Story) => <div className="settings"><div className="playbook"><Story /></div></div>],
  args: { spaceKey: "WEB", playbook: planning, changes: 0, busy: false, onRestore: fn(async () => true), onReset: fn(async () => true), onError: fn() },
  parameters: { api: { playbookHistory: (name: string) => ({ name, space: "WEB", versions }) } },
} satisfies Meta<typeof PlaybookHistory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Versions: Story = {};

/** Picking an older version shows the diff from the current text, and Restore saves it again. */
export const RestoreVersion: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Saved by claude-code/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Restore this version" }));
    await expect(args.onRestore).toHaveBeenCalledWith("- Plan in milestones.");
  },
};

/** A reset entry restores by resetting the space again. */
export const ResetEntry: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Reset by alice/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Reset to the inherited text" }));
    await expect(args.onReset).toHaveBeenCalled();
  },
};

export const Empty: Story = { parameters: { api: { playbookHistory: (name: string) => ({ name, space: "WEB", versions: [] }) } } };

export const Loading: Story = { parameters: { api: { playbookHistory: () => pending() } } };
