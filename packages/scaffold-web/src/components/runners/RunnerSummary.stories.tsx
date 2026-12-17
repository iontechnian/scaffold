import type { Meta, StoryObj } from "@storybook/react-vite";
import { offlineRunner, runner } from "../../stories/fixtures";
import { RunnerSummary } from "./RunnerSummary";

const meta = { title: "Runners/RunnerSummary", component: RunnerSummary, args: { runner: runner() } } satisfies Meta<typeof RunnerSummary>;
export default meta;
type Story = StoryObj<typeof meta>;

/** With budgets per run and per task (RUN-12). */
export const Online: Story = {};
/** No heartbeat for an hour and a half, no sandbox named and no budgets. */
export const Offline: Story = { args: { runner: offlineRunner } };
