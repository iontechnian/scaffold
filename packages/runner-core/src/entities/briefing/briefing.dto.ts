import type { TaskMentions } from "./task-mentions.js";

/** A pull request a task has, from GitHub's links, its runs or its `metadata.pr`. */
export interface BriefingPullRequestDTO {
  url: string;
  /** GitHub's state when the PR is linked through GitHub; null when only its URL is known (a run's or `metadata.pr`). */
  state: "open" | "closed" | "merged" | null;
  title: string | null;
}

/** One of a task's runs, briefly. */
export interface BriefingRunDTO {
  id: string;
  attempt: number;
  status: string;
  pr: string | null;
}

/** A task link: ref, title and status. */
export interface BriefingTaskLinkDTO {
  ref: string;
  title: string;
  status: string;
}

/** How a related task relates to the briefed one. */
export type BriefingRelation = "depends_on" | "parent" | "sibling" | "mentioned";

/** An earlier related task and what it touched. */
export interface BriefingRelatedTaskDTO extends BriefingTaskLinkDTO {
  relations: BriefingRelation[];
  /** Its `metadata.files`, which a build records when it hands over (docs/task-workflow.md step 4). */
  files: string[];
  pull_requests: BriefingPullRequestDTO[];
  runs: BriefingRunDTO[];
}

/** A file earlier related tasks touched, with the tasks that touched it. */
export interface BriefingFileDTO {
  path: string;
  tasks: string[];
}

/** An open pull request of another task in the space. */
export interface BriefingOpenPullRequestDTO extends BriefingTaskLinkDTO {
  pull_requests: BriefingPullRequestDTO[];
  /** Its run's status when a runner has an open run for it: `waiting` is a PR handed to the person (D75), `active` one being built. */
  run_status: string | null;
  /** The files it touches that the task or another related task touched too, so the build may conflict with it. */
  overlap: string[];
  /** Its `metadata.files`, when recorded. */
  files: string[];
}

/** `GET /api/briefings/:task`: what a build agent gets up front (docs/suite/runner.md §5, RUN-8). */
export interface BriefingDTO {
  task: BriefingTaskLinkDTO & {
    id: string;
    space: string;
    list: string;
    priority: string | null;
    description: string | null;
    parent: BriefingTaskLinkDTO | null;
    depends_on: BriefingTaskLinkDTO[];
    /** The latest comments, oldest first, each body cut to 1500 characters. */
    comments: { author: string; kind: string; body: string; created_at: string }[];
    attachments: { uri: string; kind: string; title: string | null }[];
    pull_requests: BriefingPullRequestDTO[];
    /** Its earlier runs: a follow-up or a new attempt. */
    runs: BriefingRunDTO[];
  };
  /** What the description names: decisions, questions, docs, paths, tasks (only refs whose key is a space) and links. */
  mentions: TaskMentions;
  /** Its dependencies, parent, siblings and the tasks its description names, at most 25. */
  related: BriefingRelatedTaskDTO[];
  /** The files those tasks touched, and the task itself in an earlier attempt, most touched first, at most 60. */
  files: BriefingFileDTO[];
  /** Open PRs of other tasks in the space (in progress or in review), those touching the same files first, at most 30. */
  open_pull_requests: BriefingOpenPullRequestDTO[];
  /** All of the above as markdown, for the runner to put in the build agent's prompt. */
  markdown: string;
}
