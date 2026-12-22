import { z } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";

/**
 * A tool's input schema that keeps unknown arguments instead of dropping them, so `run`'s `strict`
 * option can refuse them (SCAFF-23). Use it for a tool whose call with fewer arguments does
 * something else, as claim_task's does (no `task` claims the best ready task): a misspelt argument
 * would otherwise be dropped silently and the call would do the other thing.
 *
 * Typed as the plain object of `shape`, so a tool's handler sees the same argument type as with the
 * raw shape; the unknown keys only reach `run`, which checks them before the handler runs.
 */
export function strictInput<T extends z.ZodRawShape>(shape: T): z.ZodObject<T> {
  return z.looseObject(shape) as unknown as z.ZodObject<T>;
}

/** Throws `VALIDATION` naming the arguments `args` has that `shape` doesn't, with the accepted ones in the hint. */
export function refuseUnknownArguments(args: object, shape: z.ZodRawShape): void {
  const accepted = Object.keys(shape);
  const unknown = Object.keys(args).filter((key) => !Object.hasOwn(shape, key));
  if (unknown.length === 0) return;
  const names = unknown.map((key) => `"${key}"`).join(", ");
  throw new ScaffoldError(
    "VALIDATION",
    `Unknown argument${unknown.length === 1 ? "" : "s"} ${names}; nothing was done.`,
    `Accepted arguments: ${accepted.join(", ")}. Check the spelling and call again.`,
  );
}
