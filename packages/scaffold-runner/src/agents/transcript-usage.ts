import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { UsageTally, type TallyTotals } from "./usage-tally.js";

/**
 * What a session spent since a time, read from its transcript files (RUN-23): the session's own
 * `<projects>/<project>/<session>.jsonl` and its subagents' `<session>/subagents/*.jsonl`, every
 * assistant entry whose `timestamp` is at or after `since`, kept once per message id
 * (`UsageTally`). The files are read whole rather than through the SDK's `getSessionMessages`,
 * which follows only the main chain (no subagents, nothing before a compaction) and drops the
 * timestamps. Null when the session's transcript isn't found.
 */
export async function transcriptUsage(projectsDir: string, sessionId: string, since: string): Promise<TallyTotals | null> {
  const tally = new UsageTally();
  return (await addTranscript(projectsDir, sessionId, since, tally)) ? tally.totals() : null;
}

/** Adds what `transcriptUsage` reads to a tally, which keeps each message once (its highest counts); false when the transcript isn't found. */
export async function addTranscript(projectsDir: string, sessionId: string, since: string, tally: UsageTally): Promise<boolean> {
  const project = await findProject(projectsDir, sessionId);
  if (!project) return false;
  const files = [join(project, `${sessionId}.jsonl`)];
  const subagents = join(project, sessionId, "subagents");
  for (const f of await readdir(subagents).catch(() => [] as string[])) if (f.endsWith(".jsonl")) files.push(join(subagents, f));
  const from = Date.parse(since);
  for (const file of files) {
    const text = await readFile(file, "utf8").catch(() => "");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let entry: { type?: unknown; timestamp?: unknown; message?: unknown };
      try {
        entry = JSON.parse(line) as typeof entry;
      } catch {
        continue; // a line cut short by the kill
      }
      if (entry.type !== "assistant" || typeof entry.timestamp !== "string") continue;
      const at = Date.parse(entry.timestamp);
      if (!Number.isNaN(from) && !(at >= from)) continue;
      tally.add(entry.message);
    }
  }
  return true;
}

/** The project directory holding the session's transcript (one per working directory). */
async function findProject(projectsDir: string, sessionId: string): Promise<string | null> {
  for (const dir of await readdir(projectsDir).catch(() => [] as string[])) {
    const project = join(projectsDir, dir);
    if ((await readdir(project).catch(() => [] as string[])).includes(`${sessionId}.jsonl`)) return project;
  }
  return null;
}
