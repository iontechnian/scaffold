import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn, userEvent, within } from "storybook/test";
import { ApiError, type TaskPullRequest } from "../../api";
import type { PullRequestClient } from "../../api/pull-requests";
import { pullRequest, pullRequestsInEveryState, syncReport } from "../../stories/fixtures";
import { PullRequests } from "./PullRequests";

const github = { repo: "acme/web", url: "https://github.com/acme/web" };

/**
 * The section over an in-memory task: linking any number but 404 adds an open PR linked by hand (404 is
 * refused as GitHub would), unlinking removes it, as the drawer would see after rereading the task.
 * Refresh syncs for a second and finds #51, a PR whose branch names WEB-2, linked automatically.
 */
function Stateful({ initial }: { initial: TaskPullRequest[] }) {
  const [prs, setPrs] = useState(initial);
  const client: PullRequestClient = {
    linkPullRequest: async (task, ref) => {
      const number = Number(/(\d+)$/.exec(ref)?.[1]);
      if (!number || number === 404) throw new ApiError(`Pull request acme/web#${ref} on GitHub was not found.`, "Check the number; WEB's repo is acme/web.", undefined, "NOT_FOUND");
      const pr = pullRequest({ number, title: `Linked by hand: #${number}`, linked: "manual", updated_at: new Date().toISOString() });
      setPrs((all) => [...all.filter((p) => p.number !== number), pr].sort((a, b) => a.number - b.number));
      return { task, pull_request: pr };
    },
    syncPullRequests: async () => {
      await new Promise((r) => setTimeout(r, 1000));
      const found = pullRequest({ number: 51, title: "Magic link: resend after expiry", head_branch: "WEB-2-resend-magic-link", updated_at: new Date().toISOString() });
      setPrs((all) => (all.some((p) => p.number === 51) ? all : [...all, found]));
      return syncReport();
    },
    unlinkPullRequest: async (task, uri) => {
      const pr = prs.find((p) => p.uri === uri)!;
      setPrs((all) => all.filter((p) => p.uri !== uri));
      return { task, unlinked: pr };
    },
  };
  return <PullRequests task={{ ref: "WEB-2", space: "WEB", pull_requests: prs.length ? prs : undefined }} github={github} client={client} onChanged={() => {}} confirm={(t) => window.confirm(t)} />;
}

/** A client whose sync answers with `sync`; linking and unlinking just log. */
const stubClient = (sync: PullRequestClient["syncPullRequests"]): PullRequestClient => ({ linkPullRequest: fn(), unlinkPullRequest: fn(), syncPullRequests: fn(sync) });
/** Presses Refresh, for the stories that show what a sync gives. */
const pressRefresh: Story["play"] = async ({ canvasElement }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: /refresh/i }));
};

const meta = {
  title: "GitHub/PullRequests",
  component: PullRequests,
  args: { task: { ref: "WEB-2", space: "WEB", pull_requests: pullRequestsInEveryState }, github, onChanged: fn(), confirm: () => true, client: stubClient(async () => syncReport()) },
  decorators: [(Story) => <div className="drawer-body" style={{ maxWidth: 560 }}>{Story()}</div>],
} satisfies Meta<typeof PullRequests>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every state, review decision and checks state, linked both ways. */
export const EveryState: Story = {};
/** No PR linked yet: says how PRs link themselves. */
export const Empty: Story = { args: { task: { ref: "WEB-2", space: "WEB", pull_requests: undefined } } };
/** A space without a repo: the section isn't shown. */
export const NoRepo: Story = { args: { github: undefined } };
/** Link and unlink against an in-memory task (try 42, #45, a URL, or 404 for a refusal). */
export const Interactive: Story = { render: () => <Stateful initial={pullRequestsInEveryState.slice(0, 2)} /> };
/** Refresh pressed, the sync still running: the button says so and can't be pressed again. */
export const Syncing: Story = { args: { client: stubClient(() => new Promise(() => {})) }, play: pressRefresh };
/** Refresh refused by the server (here: GitHub not connected), with its message and hint in the section. */
export const SyncRefused: Story = {
  args: {
    client: stubClient(async () => ({ skipped: { message: "GitHub isn't connected.", hint: "An admin connects it on the GitHub screen (the sidebar's foot)." }, repos: [] })),
  },
  play: pressRefresh,
};
/** Refresh while GitHub's rate limit is spent: the repo wasn't synced, and the section says until when. */
export const SyncRateLimited: Story = {
  args: {
    client: stubClient(async () =>
      syncReport({ outcome: "rate_limited", changed: 0, pull_requests: 0, rate_limited_until: "2026-12-09T10:00:00.000Z", error: "GitHub's rate limit is down to its reserve; syncing again after 2026-12-09T10:00:00.000Z." }),
    ),
  },
  play: pressRefresh,
};
/** Refresh rejected outright (a server error), shown with its hint. */
export const SyncFailed: Story = {
  args: { client: stubClient(async () => Promise.reject(new ApiError("Space WEB has no GitHub repo.", "Set one in Space settings' GitHub section.", undefined, "VALIDATION"))) },
  play: pressRefresh,
};
