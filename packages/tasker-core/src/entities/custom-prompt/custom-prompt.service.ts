import { type ActivityLogger, type ActorScope, type Clock, type IdGenerator, invalid, notFound, requireAdmin } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { checkCustomPrompt } from "./custom-prompt-rules.js";
import type { CustomPromptDTO, RenderedPromptDTO } from "./custom-prompt.dto.js";
import type { CustomPromptRepository } from "./custom-prompt.repository.js";
import type { SetCustomPromptInput } from "./custom-prompt.shapes.js";
import { renderTemplate } from "./prompt-template.js";

const LIST_HINT = "List the custom prompts with `scaffold prompt list`.";

/**
 * Custom prompts: MCP prompts an admin defines (name, arguments, template body), served next to the
 * built-in plan_goal and review_task. Instance-wide. Reads are open to everyone; writes reach other
 * users' agents, so they are admin-only (decisions.md D48), like playbooks; `scaffold prompt` makes them (PUT /api/prompts/:name).
 */
export class CustomPromptService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly prompts: CustomPromptRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Every custom prompt, by name. */
  listPrompts(): Promise<CustomPromptDTO[]> {
    return this.prompts.list(this.db);
  }

  async getPrompt(name: string): Promise<CustomPromptDTO> {
    const found = await this.prompts.findByName(this.db, name.trim().toLowerCase());
    if (!found) throw notFound(`Custom prompt "${name}"`, LIST_HINT);
    return found;
  }

  /**
   * Fills the prompt's body with the given argument values. A missing optional argument renders
   * empty; a missing required one is refused. Read at call time, so an edited body applies on the
   * next call even on a long-lived connection.
   */
  async renderPrompt(name: string, values: Record<string, string | undefined>): Promise<RenderedPromptDTO> {
    const p = await this.getPrompt(name);
    const missing = p.arguments.filter((a) => a.required && !values[a.name]?.trim()).map((a) => a.name);
    if (missing.length) throw invalid(`Prompt "${p.name}" needs ${missing.join(", ")}.`, `Pass ${missing.map((n) => `"${n}"`).join(", ")} when getting the prompt.`);
    return { name: p.name, text: renderTemplate(p.body, values) };
  }

  /**
   * Create or replace a custom prompt by name. The previous definition is kept in the activity log.
   * Two creates of the same new name at once: the second insert hits the unique index on `name`,
   * so it runs once more and updates the row the first one wrote.
   */
  async setPrompt(input: SetCustomPromptInput): Promise<CustomPromptDTO> {
    requireAdmin(this.scope, "Changing a custom prompt", "scaffold prompt set <name> --file <file>.md [--arg ...]");
    const p = checkCustomPrompt(input);
    try {
      await this.write(p);
    } catch (err) {
      // Dialect-neutral check for a lost insert race: the name exists now, so retry as an update.
      if (!(await this.prompts.findByName(this.db, p.name))) throw err;
      await this.write(p);
    }
    return this.getPrompt(p.name);
  }

  private async write(p: ReturnType<typeof checkCustomPrompt>): Promise<void> {
    const values = { title: p.title, description: p.description, arguments: JSON.stringify(p.arguments), body: p.body, updated_by: this.scope.actor.id, updated_at: this.clock.now() };
    await this.db.transaction().execute(async (trx) => {
      const before = await this.prompts.findByName(trx, p.name);
      if (before) await trx.updateTable("custom_prompts").set(values).where("id", "=", before.id).execute();
      else await trx.insertInto("custom_prompts").values({ id: this.ids.newId("cpr"), name: p.name, ...values }).execute();
      await this.activity.log(trx, {
        action: "prompt_updated",
        summary: `${this.scope.who} ${before ? "updated" : "created"} the custom prompt ${p.name}`,
        changes: {
          body: [before?.body ?? null, p.body],
          ...(JSON.stringify(before?.arguments ?? null) !== JSON.stringify(p.arguments) && { arguments: [before?.arguments ?? null, p.arguments] }),
          ...((before?.title ?? null) !== p.title && { title: [before?.title ?? null, p.title] }),
          ...((before?.description ?? null) !== p.description && { description: [before?.description ?? null, p.description] }),
        },
      });
    });
  }

  /** Remove a custom prompt. Its last definition is kept in the activity log. */
  async deletePrompt(name: string): Promise<CustomPromptDTO> {
    requireAdmin(this.scope, "Deleting a custom prompt", "scaffold prompt delete <name>");
    return this.db.transaction().execute(async (trx) => {
      const before = await this.prompts.findByName(trx, name.trim().toLowerCase());
      if (!before) throw notFound(`Custom prompt "${name}"`, `Nothing to delete. ${LIST_HINT}`);
      await trx.deleteFrom("custom_prompts").where("id", "=", before.id).execute();
      await this.activity.log(trx, {
        action: "prompt_deleted",
        summary: `${this.scope.who} deleted the custom prompt ${before.name}`,
        changes: { body: [before.body, null], arguments: [before.arguments, null], title: [before.title, null], description: [before.description, null] },
      });
      return before;
    });
  }
}
