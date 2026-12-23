import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "../review/findings.js";

/**
 * What the runner remembers about a run between stages that scaffold doesn't store: the last
 * review's findings and head, the last failed check's output, and why a stage failed in full (a
 * stage's summary holds 500 characters). Kept in a file per run under the state dir, so a restart
 * keeps them; losing them costs only detail, since the findings are also on the PR and the checks
 * can be run again (runner.md §5: the runner keeps nothing it can't rebuild).
 */
export interface RunNotes {
  findings?: Finding[] | null;
  reviewEffort?: string;
  reviewedHead?: string;
  checkOutput?: string;
  /** Titles of findings decision agents dismissed or deferred, which a re-review doesn't raise again. */
  settled?: string[];
  /** Checklist items the build and follow-up agents reported finished, and left open with why (RUN-25), for the hand-off. */
  checklistDone?: string[];
  checklistLeft?: { item: string; reason: string }[];
  /** The full reason a stage failed, for the park comment; cleared when the next stage starts, so a later park doesn't show it. */
  parkDetail?: string;
  /** The build agent's full `already_done` answer (RUN-29), for the comment (the stage summary holds 500 characters). */
  alreadyDone?: string;
}

export interface RunNotesStore {
  get(run: string): RunNotes;
  set(run: string, patch: Partial<RunNotes>): void;
  drop(run: string): void;
}

export class FileRunNotes implements RunNotesStore {
  constructor(private readonly dir: string) {}

  private file(run: string) {
    return join(this.dir, "runs", `${run}.json`);
  }

  get(run: string): RunNotes {
    try {
      return JSON.parse(readFileSync(this.file(run), "utf8")) as RunNotes;
    } catch {
      return {};
    }
  }

  set(run: string, patch: Partial<RunNotes>) {
    mkdirSync(join(this.dir, "runs"), { recursive: true });
    writeFileSync(this.file(run), JSON.stringify({ ...this.get(run), ...patch }, null, 2));
  }

  drop(run: string) {
    rmSync(this.file(run), { force: true });
  }
}

export class MemoryRunNotes implements RunNotesStore {
  private readonly notes = new Map<string, RunNotes>();
  get = (run: string) => this.notes.get(run) ?? {};
  set = (run: string, patch: Partial<RunNotes>) => void this.notes.set(run, { ...this.get(run), ...patch });
  drop = (run: string) => void this.notes.delete(run);
}
