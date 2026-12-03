import { TaskerError } from "@scaffold/tasker-core";
import type { TaskerHandle } from "../context.js";

export const completeSpace = (svc: TaskerHandle) => async (value: string | undefined) =>
  (await svc.services.spaces.listSpaces()).map((sp) => sp.key).filter((k) => k.toLowerCase().startsWith((value ?? "").trim().toLowerCase()));

export const completeTask = (svc: TaskerHandle) => async (value: string) => {
  const v = value.trim().toLowerCase();
  return (await svc.services.tasks.queryTasks({ sort: "updated", limit: 200 })).tasks.map((t) => t.ref).filter((r) => r.toLowerCase().startsWith(v)).slice(0, 50);
};

/**
 * Make sure the persona a prompt asks the agent to use exists, so its first call doesn't fail. The
 * built-in personas are `taskerModule.sharedPersonas`, so they never get an owner, whoever registers
 * them first (decisions.md D48).
 */
export async function ensurePersona(svc: TaskerHandle, persona: { id: string; display_name: string; description: string }) {
  if ((await svc.services.actors.listActors()).some((a) => a.id === persona.id)) return;
  await svc.services.actors.registerAgent(persona).catch(() => {});
}

/** Prompts have no isError channel either: put the hint in the thrown message. */
export function promptError(err: unknown): never {
  if (err instanceof TaskerError) throw new Error(`${err.code}: ${err.message}${err.hint ? ` ${err.hint}` : ""}`);
  throw err;
}

export const userMessage = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });
