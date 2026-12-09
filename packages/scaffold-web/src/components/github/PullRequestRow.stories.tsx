import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { pullRequest, pullRequestsInEveryState } from "../../stories/fixtures";
import { PullRequestRow } from "./PullRequestRow";

const meta = {
  title: "GitHub/PullRequestRow",
  component: PullRequestRow,
  args: { pr: pullRequestsInEveryState[2]!, showRepo: false, onUnlink: fn() },
  decorators: [(Story) => <ul className="pr-list" style={{ maxWidth: 520 }}>{Story()}</ul>],
} satisfies Meta<typeof PullRequestRow>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Open, approved, checks passing, linked from its branch name. */
export const OpenApproved: Story = {};
export const Draft: Story = { args: { pr: pullRequestsInEveryState[0]! } };
/** Linked by hand, review required, checks failing. */
export const ReviewRequired: Story = { args: { pr: pullRequestsInEveryState[1]! } };
export const ChangesRequested: Story = { args: { pr: pullRequestsInEveryState[3]! } };
export const Merged: Story = { args: { pr: pullRequestsInEveryState[4]! } };
/** Closed without merging, by a deleted account, no checks. */
export const Closed: Story = { args: { pr: pullRequestsInEveryState[5]! } };
/** A task with PRs from more than one repo names the repo. */
export const OtherRepo: Story = { args: { pr: pullRequest({ number: 7, repo: "acme/api", title: "Magic link: API side" }), showRepo: true } };
/** While another change is in flight, Unlink is off. */
export const Busy: Story = { args: { onUnlink: undefined } };
