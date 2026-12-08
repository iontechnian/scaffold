import type { Meta, StoryObj } from "@storybook/react-vite";
import { MilestoneProgressBar } from "./MilestoneProgressBar";

const meta = {
  title: "Tasks/Milestone/ProgressBar",
  component: MilestoneProgressBar,
  args: { progress: { done: 3, total: 8 } },
} satisfies Meta<typeof MilestoneProgressBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Partway: Story = {};
export const NoTasks: Story = { args: { progress: { done: 0, total: 0 } } };
export const Complete: Story = { args: { progress: { done: 8, total: 8 } } };
