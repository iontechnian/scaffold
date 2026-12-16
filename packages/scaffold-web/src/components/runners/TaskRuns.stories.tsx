import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import type { RunDTO } from "../../api";
import type { RunClient } from "../../api/runs";
import { parkedRun, run, waitingRun } from "../../stories/fixtures";
import { TaskRuns } from "./TaskRuns";

const stub = (runs: RunDTO[]): RunClient => ({ taskRuns: async () => runs });

const meta = {
  title: "Task drawer/TaskRuns",
  component: TaskRuns,
  args: { task: { id: "tsk_web5" }, tick: 0, onAuthRequired: fn(), client: stub([{ ...parkedRun, task: waitingRun.task }, waitingRun]) },
  decorators: [(Story) => <div className="drawer-body" style={{ maxWidth: 600 }}><Story /></div>],
} satisfies Meta<typeof TaskRuns>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two attempts, the newest first: a waiting one after a parked one. */
export const TwoAttempts: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Runs · 2")).toBeVisible();
    const attempts = canvas.getAllByText(/^Attempt \d$/).map((e) => e.textContent);
    await expect(attempts).toEqual(["Attempt 2", "Attempt 1"]);
  },
};
export const OneActive: Story = { args: { client: stub([run()]) } };
/** A task no runner has worked on: the section is hidden. */
export const NoRuns: Story = { args: { client: stub([]) } };
