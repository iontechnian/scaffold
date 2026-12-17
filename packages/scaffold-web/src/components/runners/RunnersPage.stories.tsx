import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, type RunnerDTO } from "../../api";
import type { RunnerClient } from "../../api/runners";
import { activeRun, offlineRunner, overview, question, runner, usageSummary, waitingRun } from "../../stories/fixtures";
import { RunnersPage } from "./RunnersPage";

/** A client without a server: two runners, sandbox-1 with work and a question; assigning changes the runner in memory. */
function stubClient(runners: RunnerDTO[] = [runner(), offlineRunner], refuse?: ApiError): RunnerClient {
  const spaceNames: Record<string, string> = { WEB: "Website", APP: "Mobile app" };
  const change = async (name: string, f: (r: RunnerDTO) => RunnerDTO) => {
    if (refuse) throw refuse;
    const i = runners.findIndex((r) => r.name === name);
    runners[i] = f(runners[i]!);
    return runners[i]!;
  };
  return {
    runners: async () => runners,
    runnerUsage: async () => usageSummary(),
    runnerOpenRuns: async (name) => (name === "sandbox-1" ? [activeRun, waitingRun] : []),
    runnerQuestions: async (name) => (name === "sandbox-1" ? [question()] : []),
    assignRunnerSpace: (name, space) => change(name, (r) => ({ ...r, spaces: [...r.spaces, { key: space, name: spaceNames[space] ?? space, archived: false }] })),
    unassignRunnerSpace: (name, space) => change(name, (r) => ({ ...r, spaces: r.spaces.filter((s) => s.key !== space) })),
  };
}

const you = overview().you;
const spaces = [{ key: "WEB", name: "Website" }, { key: "APP", name: "Mobile app" }];

const meta = {
  title: "Runners/RunnersPage",
  component: RunnersPage,
  args: { you, spaces, selected: undefined, onSelect: fn(), onOpenTask: fn(), tick: 0, onAuthRequired: fn(), client: stubClient() },
} satisfies Meta<typeof RunnersPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The first runner is selected: its work, waiting PR and question load. An admin assigns APP. */
export const Admin: Story = {
  args: { client: stubClient() },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("Pull requests waiting for you")).toBeVisible();
    await expect(await canvas.findByText(/Rate-limit the sign-in form/)).toBeVisible();
    await expect(await canvas.findByText("Usage across sandboxes")).toBeVisible();
    await expect(await canvas.findByText("Task $21.40 of $20.00")).toBeVisible();
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Assign a space" }), "APP");
    await expect(await canvas.findByRole("button", { name: "Unassign APP" })).toBeVisible();
  },
};
export const OfflineRunnerSelected: Story = { args: { selected: "sandbox-2", client: stubClient() } };
export const Member: Story = { args: { you: { ...you, role: "member" }, client: stubClient() } };
export const NoRunners: Story = { args: { client: stubClient([]) } };
/** A refused assignment shows the server's message and hint. */
export const RefusedAssign: Story = {
  args: { client: stubClient(undefined, new ApiError("Assigning a space to a runner is for admins.", "Ask an admin, or use scaffold-admin runner assign.", undefined, "FORBIDDEN")) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(await canvas.findByRole("combobox", { name: "Assign a space" }), "APP");
    await expect(await canvas.findByRole("alert")).toHaveTextContent("for admins");
  },
};
/** The questions read fails: the runner's work still shows, with the failure above it. */
export const QuestionsFail: Story = {
  args: {
    client: { ...stubClient(), runnerQuestions: async () => { throw new ApiError("Reading WEB-7 failed.", "Retry in a moment."); } },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Rate-limit the sign-in form/)).toBeVisible();
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Reading WEB-7 failed.");
  },
};
/** The usage read fails (RUN-12): the runners and their work still show, without budgets, with the failure above them. */
export const UsageFails: Story = {
  args: {
    client: { ...stubClient(), runnerUsage: async () => { throw new ApiError("Reading usage failed.", "Retry in a moment."); } },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Rate-limit the sign-in form/)).toBeVisible();
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Reading usage failed.");
    await expect(canvas.queryByText("Usage across sandboxes")).toBeNull();
  },
};
