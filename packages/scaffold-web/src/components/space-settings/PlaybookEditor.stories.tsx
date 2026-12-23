import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { playbooks } from "../../stories/fixtures";
import { PlaybookEditor } from "./PlaybookEditor";

const planning = playbooks().playbooks[0]!;
const review = playbooks().playbooks[1]!;

const meta = {
  title: "Space settings/PlaybookEditor",
  component: PlaybookEditor,
  decorators: [(Story) => <div className="settings"><div className="playbooks"><Story /></div></div>],
  args: { spaceKey: "WEB", playbook: planning, changes: 0, busy: false, change: fn(async () => true), onError: fn() },
  parameters: {
    api: {
      playbookHistory: (name: string) => ({
        name,
        space: "WEB",
        versions: [{ id: "act_2", action: "playbook_updated" as const, actor: "sam", via: null, summary: "Set planning for WEB", created_at: "2026-12-04T15:00:00.000Z", before: "- One task per pull request.", after: planning.body }],
      }),
    },
  },
} satisfies Meta<typeof PlaybookEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Set for this space: Reset to default is offered. */
export const SetForSpace: Story = {};

/** The built-in text: nothing to reset. */
export const BuiltIn: Story = { args: { playbook: review } };

/** Editing enables Save and Discard. */
export const Editing: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Planning for WEB"), "\n- Keep PRs small.");
    await userEvent.click(canvas.getByRole("button", { name: "Save for WEB" }));
    await expect(args.change).toHaveBeenCalled();
  },
};

/** History lists the space's changes under the editor. */
export const History: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "History" }));
    await expect(await canvas.findByText("Saved by sam")).toBeVisible();
  },
};

export const Busy: Story = { args: { busy: true } };
