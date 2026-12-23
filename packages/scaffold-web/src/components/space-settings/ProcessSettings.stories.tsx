import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { storyApply } from "../../stories/apply";
import { playbooks, processSetting, processSettings } from "../../stories/fixtures";
import { ProcessSettings } from "./ProcessSettings";

const meta = {
  title: "Space settings/ProcessSettings",
  component: ProcessSettings,
  decorators: [(Story) => <div className="settings"><Story /></div>],
  args: { spaceKey: "WEB", tick: 0, busy: false, admin: false, apply: storyApply(), onError: fn() },
  parameters: {
    api: {
      processSettings: () => processSettings(),
      setProcessSetting: (_space: string, name: string, value: boolean | null) =>
        processSettings({
          settings: processSettings().settings.map((s) => (s.name === name ? processSetting({ name, value: value ?? false, source: value === null ? "default" : "space", updated_by: "sam" }) : s)),
        }),
      playbooks: () => playbooks(),
    },
  },
} satisfies Meta<typeof ProcessSettings>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A member's view: the switches only. */
export const Member: Story = {};

/** Admins also edit the space's playbooks. */
export const Admin: Story = { args: { admin: true } };

/** Turning a switch on sets it for this space, which then offers going back to the instance-wide setting. */
export const TurnOn: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByLabelText("New tasks start in Backlog"));
    await waitFor(() => expect(canvas.getByLabelText("New tasks start in Backlog")).toBeChecked());
    await expect(canvas.getAllByRole("button", { name: "Use the instance-wide setting" })).toHaveLength(2);
  },
};
