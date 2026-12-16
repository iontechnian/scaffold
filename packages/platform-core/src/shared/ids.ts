import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"; // Crockford base32, lowercase

let lastTime = 0;
let counter = 0;

function encodeTime(ms: number): string {
  let out = "";
  let n = ms;
  for (let i = 0; i < 9; i++) {
    out = ALPHABET[n % 32] + out;
    n = Math.floor(n / 32);
  }
  return out;
}

function randomPart(len: number): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i]! % 32];
  return out;
}

/**
 * Prefixed, time-sortable IDs such as `tsk_01jc3k9xa0007f3kq2m`.
 * The prefix makes IDs self-describing for agents; lexical order == creation order,
 * which lets the activity log use IDs directly as pagination cursors.
 */
/**
 * Every id prefix, one per line so a new entity adds a line instead of editing a shared one.
 * Tasker's prefixes are listed here too for now; moving them to their modules is PLAT-4's call.
 */
export type IdPrefix =
  | "spc" // space
  | "sts" // status
  | "lst" // list
  | "fol" // folder (groups lists within a space)
  | "tsk" // task
  | "cmt" // comment
  | "act" // activity entry
  | "tok" // access token
  | "pbk" // playbook override
  | "prs" // process setting (instance-wide or per space)
  | "cpr" // custom prompt
  | "view" // saved view
  | "chk" // checklist item
  | "fld" // custom field
  | "evd" // evidence record (proof of work on a task)
  | "evs" // evidence section
  | "att" // attachment (a doc or asset linked to a task)
  | "col" // docs collection
  | "upl" // upload (a one-time upload URL for an asset)
  | "ast" // asset (a stored file)
  | "ghp" // GitHub pull request (cached; its links to tasks are keyed by task and PR)
  | "rnr" // runner (the program in a sandbox that builds released tasks)
  | "run" // run (one attempt of a runner at a task)
  | "rst" // run stage
  | "rdc" // run decision (a decision agent's reply in a run)
  | "sbx" // sandbox definition (what a sandbox is made from)
  | "doc"; // doc (a page or file in a collection)

export function newId(prefix: IdPrefix): string {
  const now = Date.now();
  if (now === lastTime) counter++;
  else {
    lastTime = now;
    counter = 0;
  }
  const seq = counter.toString(32).padStart(3, "0");
  return `${prefix}_${encodeTime(now)}${seq}${randomPart(7)}`;
}

/** Generates new ids. Injected so tests can make ids deterministic if they need to. */
export interface IdGenerator {
  newId(prefix: IdPrefix): string;
}

export const defaultIdGenerator: IdGenerator = { newId };
