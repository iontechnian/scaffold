import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { overview } from "../../stories/fixtures";
import { SpaceRow } from "./SpaceRow";

const web = overview().spaces[0]!;

const meta = {
  title: "Sidebar/SpaceRow",
  component: SpaceRow,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260, minHeight: 160 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: {
    space: web,
    active: false,
    settings: false,
    collapsed: false,
    collapsible: true,
    onToggle: fn(),
    onOpen: fn(),
    onNewList: fn(),
    onNewFolder: fn(),
    onNewCollection: fn(),
    onSettings: fn(),
  },
} satisfies Meta<typeof SpaceRow>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Expanded, with its open-task count (done and cancelled don't count). */
export const Expanded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByLabelText("Collapse Website"));
    await expect(args.onToggle).toHaveBeenCalled();
  },
};

export const Collapsed: Story = { args: { collapsed: true } };

export const BoardShown: Story = { args: { active: true } };

export const SettingsShown: Story = { args: { settings: true } };

/** Nothing to hide and no open tasks: no chevron or count. */
export const Bare: Story = { args: { collapsible: false, space: { ...web, task_counts: { done: 2 } } } };
