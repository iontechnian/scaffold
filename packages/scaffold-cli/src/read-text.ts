import { readFile } from "node:fs/promises";
import { ApiError } from "./api/api-error.js";

/**
 * The text a command stores (a playbook, a prompt's body, a sandbox definition): the file `--file`
 * names, or stdin with `--file -` or no `--file`. A terminal stdin is refused rather than waited on.
 */
export async function readText(file: string | undefined, input: NodeJS.ReadStream = process.stdin): Promise<string> {
  if (file && file !== "-") {
    try {
      return await readFile(file, "utf8");
    } catch (e) {
      throw new ApiError("VALIDATION", `Can't read ${file}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}.`, "Check the path given to --file.");
    }
  }
  if (input.isTTY) throw new ApiError("VALIDATION", "No text given.", "Pass --file <file>, or pipe the text on stdin.");
  const chunks: Buffer[] = [];
  for await (const c of input) chunks.push(typeof c === "string" ? Buffer.from(c) : (c as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}
