import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { activeRun, waitingRun } from "../../stories/fixtures";
import { RunnerWork } from "./RunnerWork";

const meta = { title: "Runners/RunnerWork", component: RunnerWork, args: { runs: [activeRun, waitingRun], onOpenTask: fn() } } satisfies Meta<typeof RunnerWork>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WorkingAndWaiting: Story = {};
export const Idle: Story = { args: { runs: [] } };
