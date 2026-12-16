import type { Meta, StoryObj } from "@storybook/react-vite";
import { offlineRunner, runner } from "../../stories/fixtures";
import { RunnerSummary } from "./RunnerSummary";

const meta = { title: "Runners/RunnerSummary", component: RunnerSummary, args: { runner: runner() } } satisfies Meta<typeof RunnerSummary>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Online: Story = {};
/** No heartbeat for an hour and a half, and no sandbox named. */
export const Offline: Story = { args: { runner: offlineRunner } };
