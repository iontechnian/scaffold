import { ScaffoldError } from "@scaffold/platform-core";
import { serialize } from "./serialize.js";

/**
 * A resource read returning `load()`'s result as JSON. Resource reads have no isError channel,
 * so a ScaffoldError becomes a thrown message carrying its code and recovery hint.
 */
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
