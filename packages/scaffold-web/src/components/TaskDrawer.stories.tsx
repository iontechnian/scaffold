import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import type { TaskDetail } from "../api";
import { ApiError, pending } from "../stories/api-stub";
import { activeRun, overview, pullRequestsInEveryState, space, taskDetail } from "../stories/fixtures";
import { TaskDrawer } from "./TaskDrawer";

/** WEB with its repo, so the drawer's pull request section can link and sync. */
const withRepo = overview({ spaces: [{ ...space(), github: { repo: "acme/web", url: "https://github.com/acme/web" }, task_counts: overview().spaces[0]!.task_counts }] });

const meta = {
  title: "Task drawer/TaskDrawer",
  component: TaskDrawer,
  parameters: {
    layout: "fullscreen",
    // `task` comes from the defaults (WEB-2 in full); a save answers with the task as patched.
    api: {
      taskRuns: () => [],
      updateTask: (ref: string, patch: Partial<TaskDetail>) => taskDetail({ ref, ...patch, version: 5 }),
    },
  },
  args: { taskRef: "WEB-2", overview: overview(), tick: 0, onClose: fn(), onOpen: fn(), onResolved: fn(), onChanged: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof TaskDrawer>;
export default meta;
type Story = StoryObj<typeof meta>;

/** WEB-2 in full: properties, description, checklist, a subtask, a dependency, fields and the conversation. */
export const Task: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByText("Fix the flaky upload test"));
    await expect(args.onOpen).toHaveBeenCalledWith("WEB-3");
  },
};

/** Changing the status saves through `api.updateTask` with the task's version, and tells the app. */
export const ChangeStatus: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(await canvas.findByDisplayValue("To Do"), "In Progress");
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

/** An agent holds the task's lease. */
export const Leased: Story = {
  parameters: { api: { task: (ref: string) => taskDetail({ ref, lease: { owner: "claude-code", expires_at: "2026-12-07T11:00:00.000Z" } }) } },
};

/** Linked pull requests and a runner's run, on a space with a repo. */
export const PullRequestsAndRuns: Story = {
  args: { overview: withRepo },
  parameters: { api: { task: (ref: string) => taskDetail({ ref, pull_requests: pullRequestsInEveryState }), taskRuns: () => [activeRun] } },
};

/** A subtask with its parent above the title, metadata, and someone else's task blocking on it. */
export const Subtask: Story = {
  args: { taskRef: "WEB-9" },
  parameters: {
    api: {
      task: () =>
        taskDetail({
          ref: "WEB-9",
          title: "Email template",
          parent: { ref: "WEB-2", title: "Sign-in with magic link", status: "To Do", status_category: "todo" },
          subtasks: [],
          depends_on: [],
          blocking: [{ ref: "WEB-5", title: "Rate-limit the sign-in form", status: "To Do", status_category: "todo" }],
          checklist: [],
          metadata: { branch: "WEB-9-email-template" },
        }),
    },
  },
};

export const Archived: Story = { parameters: { api: { task: (ref: string) => taskDetail({ ref, archived: true }) } } };

export const Loading: Story = { parameters: { api: { task: () => pending() } } };

/** A task that can't be read shows the error above the spinner. */
export const NotFound: Story = {
  args: { taskRef: "WEB-404" },
  parameters: { api: { task: () => Promise.reject(new ApiError("Task WEB-404 not found.")) } },
  play: async ({ canvas }) => {
    // In the document rather than visible: the drawer is still sliding in.
    await expect(await canvas.findByText("Task WEB-404 not found.")).toBeInTheDocument();
  },
};

/** Opened by a task:// link with an id: once loaded, the drawer reports the ref for the URL. */
export const OpenedById: Story = {
  args: { taskRef: "tsk_2" },
  parameters: { api: { task: () => taskDetail() } },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onResolved).toHaveBeenCalledWith("WEB-2"));
  },
};
