import { z } from "zod";
import type { CustomPromptDTO } from "@scaffold/tasker-core";
import type { McpContext } from "../context.js";
import { promptError, userMessage } from "./prompt-helpers.js";

function argsSchema(p: CustomPromptDTO) {
  return Object.fromEntries(
    p.arguments.map((a) => {
      const s = a.required ? z.string() : z.string().optional();
      return [a.name, s.describe(a.description ?? a.name)];
    }),
  );
}

/** Names already reported as not served, so a clash is logged once per process, not on every /mcp request. */
const reported = new Set<string>();

/**
 * The prompts an admin defined (`scaffold-admin prompt set`), read from the database when the server
 * is built. Registered in `taskerMcp.latePrompts`, after every module's own prompts (D47), so they
 * are listed after the built-in ones and a stored name that a module's prompt uses is skipped. The list is fixed per server: over HTTP (a server per
 * request) a new or deleted prompt shows on the next request, over stdio after a reconnect. The
 * body is read again on every call, so an edit applies at once. A writer sharing the process would
 * call `server.sendPromptListChanged()` after registering; none does yet (writes are CLI-only).
 */
export async function registerCustomPrompts({ server, svc }: McpContext) {
  for (const p of await svc.services.customPrompts.listPrompts()) {
    try {
      server.registerPrompt(
        p.name,
        { title: p.title ?? undefined, description: p.description ?? undefined, argsSchema: argsSchema(p) },
        async (args: Record<string, string | undefined>) => {
          try {
            return userMessage((await svc.services.customPrompts.renderPrompt(p.name, args)).text);
          } catch (err) {
            return promptError(err);
          }
        },
      );
    } catch (err) {
      // A name a module's prompt uses (e.g. one added after this prompt was defined): skip it
      // rather than fail the whole server.
      if (!reported.has(p.name)) {
        reported.add(p.name);
        console.error(`Custom prompt "${p.name}" not served: ${(err as Error).message}; rename or delete it with scaffold-admin prompt.`);
      }
    }
  }
}
