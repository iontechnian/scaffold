import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { list, releaseFolder } from "../../stories/fixtures";
import { ListRow } from "./ListRow";

const meta = {
  title: "Sidebar/ListRow",
  component: ListRow,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><Story /></aside>],
  args: { list: list({ name: "Frontend", open_tasks: 4 }), active: false, folders: [releaseFolder], onOpen: fn(), onMove: fn(), onSetMilestone: fn() },
} satisfies Meta<typeof ListRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = {};
export const Active: Story = { args: { active: true } };
export const Milestone: Story = { args: { list: list({ name: "Beta", milestone: true, due_at: "2026-12-20T00:00:00.000Z", progress: { done: 3, total: 8 } }) } };
export const InAFolder: Story = { args: { inFolder: true, list: releaseFolder.lists[0]! } };
