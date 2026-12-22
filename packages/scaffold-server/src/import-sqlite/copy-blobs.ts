import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { ScaffoldError } from "@scaffold/platform-core";

export interface BlobCopyReport {
  /** Files copied into the target's `blobs/`. */
  copied: number;
  /** Files the target already had, complete (their content hashes to their name), left as they were. */
  present: number;
  /** Hashes of ready assets whose file the target doesn't hold intact afterwards (missing or damaged in the old store too). */
  missing: string[];
}

/**
 * Copies Docs' blob store (`<from>/blobs/ab/cd/<sha256>`, docs/suite/docs.md §3) into `<to>/blobs`.
 * A SQLite instance kept it in the directory of its database file unless `SCAFFOLD_DATA_DIR` was set.
 * Each file is copied to a temporary name beside its target and renamed into place, so a file under
 * its final name is always complete. Blobs are named by their content's hash, so a file the target
 * already has is left alone when its content still hashes to its name, and copied over when it
 * doesn't (a damaged file, or one cut short by an interrupted run before the rename); running it
 * again after a failed import copies only what is missing or damaged. The store's own `tmp/`
 * (unfinished uploads) is skipped. `expected` are the hashes the database's ready assets name;
 * those the target doesn't hold intact afterwards are reported, not fatal, since the rows still import.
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
  const intact = new Set<string>();
  if (source !== target) {
    for (const file of await blobFiles(source)) {
      const dest = join(target, file);
      if (existsSync(dest) && (await isIntact(dest))) {
        report.present++;
        intact.add(dest);
      } else {
        await copyInto(join(source, file), dest);
        report.copied++;
      }
    }
  }
  for (const sha of expected) {
    const file = join(target, sha.slice(0, 2), sha.slice(2, 4), sha);
    if (!intact.has(file) && !(existsSync(file) && (await isIntact(file)))) report.missing.push(sha);
  }
  return report;
}

/** Copies to a temporary name in the target's directory, then renames it into place. */
async function copyInto(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  const tmp = join(dirname(to), `.${basename(to).slice(0, 8)}-import-${randomBytes(6).toString("hex")}`);
  try {
    await copyFile(from, tmp);
    await rename(tmp, to);
  } finally {
    await rm(tmp, { force: true });
  }
}

/** Whether a blob's content hashes to its name (a store file's name is its sha256). */
async function isIntact(file: string): Promise<boolean> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex") === basename(file);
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
