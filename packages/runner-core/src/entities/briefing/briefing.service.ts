import { ScaffoldError, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isOpenRun } from "../run/run-status.js";
import { resolveTask } from "../run/task-ref.js";
import type { BriefingDTO, BriefingFileDTO, BriefingOpenPullRequestDTO, BriefingRelatedTaskDTO, BriefingRelation, BriefingTaskLinkDTO } from "./briefing.dto.js";
import type { GetBriefingInput } from "./briefing.shapes.js";
import type { BriefingRunRow, BriefingRunsRepository } from "./briefing-runs.repository.js";
import type { BriefingTaskerServices, BriefingTaskLinkSource, BriefingTaskSource } from "./briefing-services.port.js";
import { briefingText } from "./briefing-text.js";
import { runDTO, taskFiles, taskPullRequests } from "./task-work.js";
import { taskMentions } from "./task-mentions.js";

const DEFAULT_COMMENTS = 10;
const MAX_COMMENT_CHARS = 1500;
const MAX_MENTIONED = 15;
const MAX_RELATED = 25;
const MAX_FILES = 60;
/** Tasks in progress or in review read for their open PRs; a space rarely has more open at once. */
const MAX_OPEN_CANDIDATES = 50;
const MAX_OPEN = 30;

const link = (t: BriefingTaskLinkSource): BriefingTaskLinkDTO => ({ ref: t.ref, title: t.title, status: t.status });
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * The briefing a build agent gets up front (docs/suite/runner.md §5, decisions.md D76 (5), RUN-8):
 * the task, what its description names, the files earlier related tasks touched (their
 * `metadata.files`, PRs and runs) and the open PRs of the space's other tasks touching those files,
 * waiting ones included, with all of it as markdown for the runner to pass in. Read through Tasker's
 * services, which the adapter passes in at call time, as released work does; read-only, for anyone
 * signed in, and it writes no activity.
 */
export class BriefingService {
  constructor(
    private readonly db: Db,
    private readonly runRows: BriefingRunsRepository,
    private readonly links: LinkRegistry,
  ) {}

  async get(tasker: BriefingTaskerServices, input: GetBriefingInput): Promise<BriefingDTO> {
    const ref = (await resolveTask(this.links, this.db, input.task)).ref;
    const n = input.comments ?? DEFAULT_COMMENTS;
    const task = await tasker.tasks.getTask({ task: ref, comments: n ? `last:${n}` : "none", activity: false });
    const cache = new Map<string, BriefingTaskSource>([[task.ref, task]]);
    const read = async (r: string): Promise<BriefingTaskSource | null> => {
      const hit = cache.get(r);
      if (hit) return hit;
      try {
        const t = await tasker.tasks.getTask({ task: r, comments: "none", activity: false });
        cache.set(r, t);
        return t;
      } catch (err) {
        // A ref the description names may be no task at all ("UTF-8") or one since deleted.
        if (err instanceof ScaffoldError && (err.code === "NOT_FOUND" || err.code === "VALIDATION")) return null;
        throw err;
      }
    };

    const named = taskMentions(task.description ?? "", task.ref);
    // Only refs whose key is a space are tasks; "UTF-8" or "SHA-256" are not, and aren't read.
    const mentions = { ...named, tasks: await this.inSpaces(named.tasks) };

    // Related tasks in order of how much they tell: dependencies, parent, mentioned, siblings.
    const relations = new Map<string, BriefingRelation[]>();
    const relate = (r: string, rel: BriefingRelation) => {
      if (r === task.ref) return;
      const list = relations.get(r) ?? [];
      if (!list.includes(rel)) list.push(rel);
      relations.set(r, list);
    };
    for (const d of task.depends_on) relate(d.ref, "depends_on");
    if (task.parent) relate(task.parent.ref, "parent");
    for (const r of mentions.tasks.slice(0, MAX_MENTIONED)) relate(r, "mentioned");
    const parent = task.parent ? await read(task.parent.ref) : null;
    for (const s of parent?.subtasks ?? []) relate(s.ref, "sibling");

    const relatedTasks: { t: BriefingTaskSource; rel: BriefingRelation[] }[] = [];
    for (const [r, rel] of relations) {
      if (relatedTasks.length >= MAX_RELATED) break;
      const t = await read(r);
      if (t) relatedTasks.push({ t, rel });
    }
    const runs = await this.runsByTask([task.id, ...relatedTasks.map((x) => x.t.id)]);

    const related: BriefingRelatedTaskDTO[] = relatedTasks.map(({ t, rel }) => ({
      ...link(t),
      relations: rel,
      files: taskFiles(t),
      pull_requests: taskPullRequests(t, runs.get(t.id) ?? []),
      runs: (runs.get(t.id) ?? []).map(runDTO),
    }));

    // The task's own files (an earlier attempt's) count too, under its own ref.
    const fileTasks = new Map<string, string[]>();
    for (const r of [{ ref: task.ref, files: taskFiles(task) }, ...related]) for (const f of r.files) fileTasks.set(f, [...(fileTasks.get(f) ?? []), r.ref]);
    const files: BriefingFileDTO[] = [...fileTasks]
      .map(([path, tasks]) => ({ path, tasks }))
      .sort((a, b) => b.tasks.length - a.tasks.length || a.path.localeCompare(b.path))
      .slice(0, MAX_FILES);

    const open = await this.openPullRequests(tasker, task, fileTasks, read);

    const briefing: Omit<BriefingDTO, "markdown"> = {
      task: {
        ...link(task),
        id: task.id,
        space: task.space,
        list: task.list,
        priority: task.priority,
        description: task.description,
        parent: task.parent ? link(task.parent) : null,
        depends_on: task.depends_on.map(link),
        comments: (n ? task.comments.slice(-n) : []).map((c) => ({ author: c.author, kind: c.kind, body: cut(c.body, MAX_COMMENT_CHARS), created_at: c.created_at })),
        attachments: (task.attachments ?? []).map((a) => ({ uri: a.uri, kind: a.kind, title: a.title })),
        pull_requests: taskPullRequests(task, runs.get(task.id) ?? []),
        runs: (runs.get(task.id) ?? []).map(runDTO),
      },
      mentions,
      related,
      files,
      open_pull_requests: open,
    };
    return { ...briefing, markdown: briefingText(briefing) };
  }

  /**
   * The open PRs of the space's other tasks in review, then in progress (at most 50 tasks read): a
   * PR GitHub has open, an open run's, or a `metadata.pr` whose state isn't known here; an ended
   * run's PR is left out unless GitHub says it is open. A task overlaps where it touches a file that
   * the briefed task or another related task touched (not only itself). Those that overlap come
   * first, waiting ones next.
   */
  private async openPullRequests(
    tasker: BriefingTaskerServices,
    task: BriefingTaskSource,
    fileTasks: ReadonlyMap<string, readonly string[]>,
    read: (ref: string) => Promise<BriefingTaskSource | null>,
  ): Promise<BriefingOpenPullRequestDTO[]> {
    // Review first: that is where handed-over and waiting PRs are. Tasker's status filter matches
    // names too, so each list is filtered on its category.
    const refs: string[] = [];
    for (const category of ["review", "in_progress"]) {
      if (refs.length >= MAX_OPEN_CANDIDATES) break;
      const found = await tasker.tasks.queryTasks({ space: task.space, status: [category], sort: "updated", limit: MAX_OPEN_CANDIDATES });
      for (const t of found.tasks) if (t.status_category === category && t.ref !== task.ref && !refs.includes(t.ref)) refs.push(t.ref);
    }
    const candidates: BriefingTaskSource[] = [];
    for (const r of refs.slice(0, MAX_OPEN_CANDIDATES)) {
      const t = await read(r);
      if (t) candidates.push(t);
    }
    const runs = await this.runsByTask(candidates.map((t) => t.id));
    const out: BriefingOpenPullRequestDTO[] = [];
    for (const t of candidates) {
      const taskRuns = runs.get(t.id) ?? [];
      const ended = new Set(taskRuns.filter((r) => !isOpenRun(r.status) && r.pr).map((r) => r.pr!.trim()));
      const prs = taskPullRequests(t, taskRuns).filter((p) => p.state === "open" || (p.state === null && !ended.has(p.url)));
      if (!prs.length) continue;
      const own = taskFiles(t);
      out.push({
        ...link(t),
        pull_requests: prs,
        run_status: taskRuns.filter((r) => isOpenRun(r.status)).at(-1)?.status ?? null,
        overlap: own.filter((f) => (fileTasks.get(f) ?? []).some((r) => r !== t.ref)),
        files: own,
      });
    }
    return out
      .sort((a, b) => b.overlap.length - a.overlap.length || Number(b.run_status === "waiting") - Number(a.run_status === "waiting") || a.ref.localeCompare(b.ref, undefined, { numeric: true }))
      .slice(0, MAX_OPEN);
  }

  /** The refs whose key names an existing space, in their order. */
  private async inSpaces(refs: readonly string[]): Promise<string[]> {
    const uris = [...new Set(refs.map((r) => `space://${r.slice(0, r.lastIndexOf("-"))}`))];
    const described = uris.length ? await this.links.describe(uris, this.db) : new Map();
    return refs.filter((r) => described.get(`space://${r.slice(0, r.lastIndexOf("-"))}`)?.exists);
  }

  private async runsByTask(taskIds: string[]): Promise<Map<string, BriefingRunRow[]>> {
    const out = new Map<string, BriefingRunRow[]>();
    for (const r of await this.runRows.ofTasks(this.db, taskIds)) out.set(r.task_id, [...(out.get(r.task_id) ?? []), r]);
    return out;
  }
}
