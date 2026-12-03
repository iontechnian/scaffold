import type { Db } from "../../shared/db.js";
import type { CustomPromptArgument, CustomPromptDTO } from "./custom-prompt.dto.js";
import type { CustomPromptsTable } from "./custom-prompt.table.js";

/** Stored arguments, read defensively: a malformed row yields no arguments rather than a broken prompt list. */
function parseArguments(text: string): CustomPromptArgument[] {
  try {
    const raw: unknown = JSON.parse(text);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((a): a is Record<string, unknown> => !!a && typeof a === "object" && typeof (a as { name?: unknown }).name === "string")
      .map((a) => ({ name: a.name as string, description: typeof a.description === "string" ? a.description : null, required: a.required === true }));
  } catch {
    return [];
  }
}

export const toCustomPromptDTO = (r: CustomPromptsTable): CustomPromptDTO => ({
  id: r.id,
  name: r.name,
  title: r.title,
  description: r.description,
  arguments: parseArguments(r.arguments),
  body: r.body,
  updated_by: r.updated_by,
  updated_at: r.updated_at,
});

export class CustomPromptRepository {
  async findByName(db: Db, name: string): Promise<CustomPromptDTO | undefined> {
    const row = await db.selectFrom("custom_prompts").selectAll().where("name", "=", name).executeTakeFirst();
    return row && toCustomPromptDTO(row);
  }

  async list(db: Db): Promise<CustomPromptDTO[]> {
    return (await db.selectFrom("custom_prompts").selectAll().orderBy("name").execute()).map(toCustomPromptDTO);
  }
}
