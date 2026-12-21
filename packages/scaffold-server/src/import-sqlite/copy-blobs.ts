import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ScaffoldError } from "@scaffold/platform-core";

export interface BlobCopyReport {
  /** Files copied into the target's `blobs/`. */
  copied: number;
  /** Files the target already had under the same hash (the same content), left as they were. */
  present: number;
  /** Hashes of ready assets that neither store has, so their content is gone. */
  missing: string[];
}

/**
 * Copies Docs' blob store (`<from>/blobs/ab/cd/<sha256>`, docs/suite/docs.md §3) into `<to>/blobs`.
 * A SQLite instance kept it in the directory of its database file unless `SCAFFOLD_DATA_DIR` was set.
 * Blobs are named by their content's hash, so a file the target already has is the same file and is
 * left alone; running it again after a failed import copies only what is missing. The store's own
 * `tmp/` (unfinished uploads) is skipped. `expected` are the hashes the database's ready assets
 * name; those found in neither store are reported, not fatal, since the rows still import.
 */
export async function copyBlobs(from: string, to: string, expected: readonly string[]): Promise<BlobCopyReport> {
  const source = join(resolve(from), "blobs");
  const target = join(resolve(to), "blobs");
  if (!existsSync(source)) {
    throw new ScaffoldError(
      "NOT_FOUND",
      `${from} has no blobs/ folder, so it isn't the old data dir.`,
      "Pass --data-dir the directory the SQLite instance kept its files in: the SQLite file's own directory (e.g. ~/.scaffold/tasker) unless SCAFFOLD_DATA_DIR was set; leave --data-dir out if it never stored files.",
    );
  }
  const report: BlobCopyReport = { copied: 0, present: 0, missing: [] };
  if (source !== target) {
    for (const file of await blobFiles(source)) {
      const dest = join(target, file);
      if (existsSync(dest)) {
        report.present++;
        continue;
      }
      await mkdir(join(dest, ".."), { recursive: true });
      await copyFile(join(source, file), dest);
      report.copied++;
    }
  }
  for (const sha of expected) {
    if (!existsSync(join(target, sha.slice(0, 2), sha.slice(2, 4), sha))) report.missing.push(sha);
  }
  return report;
}

/** The store's files, relative to its root (`ab/cd/<sha256>`), without `tmp/`. */
async function blobFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const rel = join(entry.parentPath, entry.name).slice(root.length + 1);
    if (rel.split(/[\\/]/)[0] === "tmp") continue;
    out.push(rel);
  }
  return out.sort();
}
