import { createInterface } from "node:readline";

/**
 * Reads a secret (a token or a password): typed or pasted without echo on a terminal, else the first
 * line of stdin, so `printf "%s\n" "$TOKEN" | scaffold login <url>` works in scripts. Never
 * from argv, where it would land in the shell's history and the process list. Ctrl-C exits with 130.
 * (scaffold-server has the same reader for its host commands: neither package depends on the other.)
 */
export async function readSecret(prompt: string, input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr): Promise<string> {
  if (!input.isTTY) return firstLine(input);
  return new Promise((resolve) => {
    output.write(prompt);
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.resume();
    let value = "";
    const finish = () => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          finish();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          finish();
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    input.on("data", onData);
  });
}

/** The first line of a non-terminal stdin ("" when it is empty). */
async function firstLine(input: NodeJS.ReadableStream): Promise<string> {
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    lines.close();
    return line;
  }
  return "";
}
