import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { pending } from "../../stories/api-stub";
import { storyApply } from "../../stories/apply";
import { playbooks } from "../../stories/fixtures";
import { Playbooks } from "./Playbooks";

const meta = {
  title: "Space settings/Playbooks",
  component: Playbooks,
  decorators: [(Story) => <div className="settings"><Story /></div>],
  args: { spaceKey: "WEB", tick: 0, busy: false, apply: storyApply(), onError: fn() },
  parameters: { api: { playbooks: () => playbooks() } },
} satisfies Meta<typeof Playbooks>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Planning set for WEB, review still the built-in default. */
export const Default: Story = {};

/** Before the playbooks load, only the heading shows. */
export const Loading: Story = { parameters: { api: { playbooks: () => pending() } } };
