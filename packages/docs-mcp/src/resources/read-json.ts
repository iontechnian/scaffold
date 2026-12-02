import { ScaffoldError } from "@scaffold/platform-core";
import { serialize } from "../context.js";

/** Resource reads have no isError channel, so surface the recovery hint in the thrown message (as tasker-mcp's resources do). */
export async function readJson(uri: URL, load: () => Promise<unknown>) {
  try {
    return { contents: [{ uri: uri.href, mimeType: "application/json", text: serialize(await load()) }] };
  } catch (err) {
    if (err instanceof ScaffoldError) throw new Error(`${err.code}: ${err.message}${err.hint ? ` ${err.hint}` : ""}`);
    throw err;
  }
}

/** A URI template variable as a single string. */
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
