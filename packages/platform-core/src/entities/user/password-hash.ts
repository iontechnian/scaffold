import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { invalid } from "../../shared/errors.js";

/** scrypt's parameters for one stored hash (decisions.md D87 (2): `node:crypto`, no dependency). */
export interface ScryptParams {
  /** N, the CPU and memory cost (a power of two). */
  cost: number;
  /** r. */
  blockSize: number;
  /** p. */
  parallelization: number;
}

export interface PasswordHash extends ScryptParams {
  hash: Buffer;
  salt: Buffer;
}

/**
 * What new hashes use: N = 2^15, r = 8, p = 1, about 32 MiB and tens of milliseconds per hash. Each
 * hash stores its own parameters, so raising these later leaves older hashes verifiable.
 */
export const DEFAULT_SCRYPT: ScryptParams = { cost: 2 ** 15, blockSize: 8, parallelization: 1 };

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

/** A password's length limits: long enough to matter, short enough that hashing one stays cheap. */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 1024;

function derive(password: string, salt: Buffer, p: ScryptParams): Promise<Buffer> {
  // scrypt needs 128 * N * r bytes; leave headroom over Node's 32 MiB default.
  const options: ScryptOptions = { N: p.cost, r: p.blockSize, p: p.parallelization, maxmem: 256 * p.cost * p.blockSize + 1024 * 1024 };
  return new Promise((resolve, reject) => scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, options, (err, key) => (err ? reject(err) : resolve(key))));
}

/** Refuses a password outside the length limits (VALIDATION), naming `what` ("The new password"). */
export function checkPassword(password: string, what = "The password"): void {
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw invalid(`${what} must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters long.`, `Choose a password of at least ${MIN_PASSWORD_LENGTH} characters; a few unrelated words make a good one.`);
  }
}

/** A new hash of `password` with a fresh random salt and the default parameters. */
export async function hashPassword(password: string, params: ScryptParams = DEFAULT_SCRYPT): Promise<PasswordHash> {
  const salt = randomBytes(SALT_LENGTH);
  return { ...params, salt, hash: await derive(password, salt, params) };
}

/** Whether `password` matches a stored hash, compared in constant time. */
export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  if (password.length > MAX_PASSWORD_LENGTH) return false;
  const key = await derive(password, stored.salt, stored);
  return key.length === stored.hash.length && timingSafeEqual(key, stored.hash);
}

let dummy: Promise<PasswordHash> | null = null;
/**
 * A hash nobody's password matches, checked when the username is unknown so a sign-in takes as long
 * for a missing user as for a wrong password and doesn't tell which usernames exist.
 */
export function dummyPasswordHash(): Promise<PasswordHash> {
  return (dummy ??= hashPassword(randomBytes(24).toString("base64url")));
}
