import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn } from "storybook/test";
import { ApiError, type TaskPullRequest } from "../../api";
import type { PullRequestClient } from "../../api/pull-requests";
import { pullRequest, pullRequestsInEveryState } from "../../stories/fixtures";
import { PullRequests } from "./PullRequests";

const github = { repo: "acme/web", url: "https://github.com/acme/web" };

/**
 * The section over an in-memory task: linking any number but 404 adds an open PR linked by hand (404 is
 * refused as GitHub would), unlinking removes it, as the drawer would see after rereading the task.
 */
function Stateful({ initial, onError }: { initial: TaskPullRequest[]; onError: (m: string) => void }) {
  const [prs, setPrs] = useState(initial);
  const client: PullRequestClient = {
    linkPullRequest: async (task, ref) => {
      const number = Number(/(\d+)$/.exec(ref)?.[1]);
      if (!number || number === 404) throw new ApiError(`Pull request acme/web#${ref} on GitHub was not found.`, "Check the number; WEB's repo is acme/web.", undefined, "NOT_FOUND");
      const pr = pullRequest({ number, title: `Linked by hand: #${number}`, linked: "manual", updated_at: new Date().toISOString() });
      setPrs((all) => [...all.filter((p) => p.number !== number), pr].sort((a, b) => a.number - b.number));
      return { task, pull_request: pr };
    },
    unlinkPullRequest: async (task, uri) => {
      const pr = prs.find((p) => p.uri === uri)!;
      setPrs((all) => all.filter((p) => p.uri !== uri));
      return { task, unlinked: pr };
    },
  };
  return <PullRequests task={{ ref: "WEB-2", pull_requests: prs.length ? prs : undefined }} github={github} client={client} onChanged={() => {}} onError={onError} confirm={(t) => window.confirm(t)} />;
}

const meta = {
  title: "GitHub/PullRequests",
  component: PullRequests,
  args: { task: { ref: "WEB-2", pull_requests: pullRequestsInEveryState }, github, onChanged: fn(), onError: fn(), confirm: () => true },
  decorators: [(Story) => <div className="drawer-body" style={{ maxWidth: 560 }}>{Story()}</div>],
} satisfies Meta<typeof PullRequests>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every state, review decision and checks state, linked both ways. */
export const EveryState: Story = {};
/** No PR linked yet: says how PRs link themselves. */
export const Empty: Story = { args: { task: { ref: "WEB-2", pull_requests: undefined } } };
/** A space without a repo: the section isn't shown. */
export const NoRepo: Story = { args: { github: undefined } };
/** Link and unlink against an in-memory task (try 42, #45, a URL, or 404 for a refusal). */
export const Interactive: Story = { render: (args) => <Stateful initial={pullRequestsInEveryState.slice(0, 2)} onError={args.onError} /> };
