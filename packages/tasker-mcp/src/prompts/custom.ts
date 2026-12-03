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

/**
 * The prompts an admin defined (`scaffold-admin prompt set`), read from the database when the server
 * is built and listed after the built-in ones. The list is fixed per server: over HTTP (a server per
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
      // A name another module registered first (e.g. a built-in prompt added after this one was
      // defined): skip it rather than fail the whole server.
      console.error(`Custom prompt "${p.name}" not served: ${(err as Error).message}`);
    }
  }
}
