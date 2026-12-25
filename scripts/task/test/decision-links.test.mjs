// SCAFF-64: a decision that amends, replaces or supersedes an older one must be
// back-linked, so a reader of the older one learns that part of it no longer
// holds: the older one's index line in docs/suite/decisions.md says
// "amended by Dnn" (or "replaced by", "superseded by"), and its file starts with
// a "> **Amended by Dnn** (date): ..." note above its record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const suite = join(dirname(fileURLToPath(import.meta.url)), "../../../docs/suite");
const decisionsDir = join(suite, "decisions");

/** Dnn -> file name, for every decision file. */
function decisionFiles() {
  const files = new Map();
  for (const name of readdirSync(decisionsDir)) {
    const m = /^(D\d+)-.*\.md$/.exec(name);
    if (m) files.set(m[1], name);
  }
  return files;
}

/** The parenthetical of a record's bold header: "**D92 (2026-12-21, PLAT-14; amends D91 (2)). Title.**". */
function headerMeta(id, text) {
  const start = text.indexOf(`**${id} (`);
  if (start < 0) return null;
  const end = text.indexOf("). ", start);
  return end < 0 ? null : text.slice(start + id.length + 4, end);
}

/** The decisions a header's parenthetical says it amends, replaces or supersedes. */
function amendedIn(meta) {
  const out = new Set();
  for (const m of meta.matchAll(/\b(?:amends|replaces|supersedes)\b([^;]*)/gi)) {
    for (const d of m[1].matchAll(/\bD\d+\b/g)) out.add(d[0]);
  }
  return [...out];
}

/** Whether an index line back-links the newer decision. */
function indexLineBackLinks(line, newer) {
  return new RegExp(`\\b(?:amended|replaced|superseded)\\b[^)]*?\\bby\\b[^)]*?\\b${newer}\\b`, "i").test(line);
}

/** Whether a decision file has, above its record's header, a "> **Amended by Dnn** ..." note naming the newer decision. */
function hasTopNote(id, text, newer) {
  const header = text.indexOf(`**${id} (`);
  const above = header < 0 ? "" : text.slice(0, header);
  const note = new RegExp(`^>.*\\b(?:amended|replaced|superseded)\\b.*\\bby\\b.*\\b${newer}\\b`, "im");
  return note.test(above);
}

test("helpers read headers and index lines", () => {
  assert.equal(headerMeta("D9", "**D9 (2026-12-01, X-1; amends D3 (2), D4 and runner.md §5). Title.** (1) ..."), "2026-12-01, X-1; amends D3 (2), D4 and runner.md §5");
  assert.deepEqual(amendedIn("2026-12-22, PLAT-26; amends D50 (1), implements instance.md §4"), ["D50"]);
  assert.deepEqual(amendedIn("2026-12-20, RUN-22; amends D76 (5), D84 (7)"), ["D76", "D84"]);
  assert.deepEqual(amendedIn("2026-12-16, RUN-5; confirms D72 (4)"), []);
  assert.ok(indexLineBackLinks("- [D81](x) (date) Title ((7) and (8) amended and replaced by D82)", "D82"));
  assert.ok(indexLineBackLinks("- [D76](x) (date) Title (amended by D91; D93 says what)", "D91"));
  assert.ok(!indexLineBackLinks("- [D76](x) (date) Title (amended by D91)", "D9"));
  assert.ok(!indexLineBackLinks("- [D82](x) (date; amends D81 (7)) Title", "D81"));
  assert.ok(hasTopNote("D81", "> **Amended and partly replaced by [D82](D82-x.md)** (date): (7) and (8).\n\n**D81 (date). Title.** ...", "D82"));
  assert.ok(!hasTopNote("D81", "**D81 (date). Title.** (7) ... (amended by D82)", "D82"));
  assert.ok(!hasTopNote("D81", "> **Amended by D83** (date): ...\n\n**D81 (date). Title.** D82", "D82"));
});

test("every amended decision points to the decision that amended it", () => {
  const files = decisionFiles();
  const index = readFileSync(join(suite, "decisions.md"), "utf8");
  const indexLines = new Map();
  for (const line of index.split("\n")) {
    const m = /^- \[(D\d+)\]/.exec(line);
    if (m) indexLines.set(m[1], line);
  }

  const problems = [];
  let links = 0;
  for (const [newer, name] of files) {
    const meta = headerMeta(newer, readFileSync(join(decisionsDir, name), "utf8"));
    if (meta === null) continue;
    for (const older of amendedIn(meta)) {
      links++;
      const line = indexLines.get(older);
      if (!line) problems.push(`${newer} amends ${older}, which has no line in decisions.md`);
      else if (!indexLineBackLinks(line, newer)) problems.push(`decisions.md: ${older}'s line should end "(amended by ${newer})"`);
      const olderFile = files.get(older);
      if (olderFile && !hasTopNote(older, readFileSync(join(decisionsDir, olderFile), "utf8"), newer)) {
        problems.push(`decisions/${olderFile} should start with a note naming ${newer}: "> **Amended by ${newer}** (date): what no longer holds."`);
      }
    }
  }
  assert.ok(links > 0, "expected some decisions to amend others; has the header format changed?");
  assert.deepEqual(problems, []);
});
