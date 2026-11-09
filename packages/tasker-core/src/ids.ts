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
export function newId(prefix: "spc" | "sts" | "lst" | "tsk" | "cmt" | "act" | "tok" | "pbk" | "view" | "chk" | "fld"): string {
  const now = Date.now();
  if (now === lastTime) counter++;
  else {
    lastTime = now;
    counter = 0;
  }
  const seq = counter.toString(32).padStart(3, "0");
  return `${prefix}_${encodeTime(now)}${seq}${randomPart(7)}`;
}
