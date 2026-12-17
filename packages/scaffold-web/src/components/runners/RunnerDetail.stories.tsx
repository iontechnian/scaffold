import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { activeRun, question, runner, usageSummary, waitingRun } from "../../stories/fixtures";
import { RunnerDetail } from "./RunnerDetail";

const meta = {
  title: "Runners/RunnerDetail",
  component: RunnerDetail,
  args: {
    runner: runner(),
    runs: [activeRun, waitingRun],
    questions: [question()],
    spaces: [{ key: "WEB", name: "Website" }, { key: "APP", name: "Mobile app" }],
    admin: true,
    busy: false,
    onAssign: fn(),
    onUnassign: fn(),
    onOpenTask: fn(),
  },
} satisfies Meta<typeof RunnerDetail>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Working on one task, one PR waiting for the person and an open question. */
export const WorkingWaitingAndQuestion: Story = {};
/** The same with its budgets and each run's spend against them (RUN-12). */
export const WithBudgets: Story = { args: { usage: usageSummary().runners[0] } };
export const Loading: Story = { args: { runs: null, questions: null } };
export const Member: Story = { args: { admin: false } };
