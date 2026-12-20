import { invalid, notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isSandboxName } from "./sandbox-name.js";
import type { SandboxRepository } from "./sandbox.repository.js";
import type { SandboxDefinitionsTable } from "./sandbox.table.js";

const ID = /^sbx_[0-9a-z]+$/;
/** How to find a definition, for NOT_FOUND hints. */
export const LIST_SANDBOXES_HINT = "Name the sandbox definition by its name or id (GET /api/sandboxes or `scaffold-admin sandbox list` lists them); an admin stores one with PUT /api/sandboxes/<name> or `scaffold-admin sandbox apply --file <definition>.json`.";

/** Splits `sandbox://x` to `x`; anything else is returned trimmed. */
export const sandboxTarget = (ref: string) => {
  const r = ref.trim();
  return r.toLowerCase().startsWith("sandbox://") ? r.slice("sandbox://".length) : r;
};

export const isSandboxId = (s: string) => ID.test(s);

/** Whether `target` (no scheme) can name a definition: its id or its name (in any case). */
export const isSandboxTarget = (target: string) => ID.test(target) || isSandboxName(target.toLowerCase());

/** A definition by its name, id or `sandbox://` link. VALIDATION when it can't name one, NOT_FOUND when none has it. */
export async function resolveSandbox(rows: SandboxRepository, db: Db, ref: string): Promise<SandboxDefinitionsTable> {
  const target = sandboxTarget(ref);
  if (!isSandboxTarget(target)) throw invalid(`"${ref}" is not a sandbox definition.`, LIST_SANDBOXES_HINT);
  const row = ID.test(target) ? await rows.byId(db, target) : await rows.byName(db, target.toLowerCase());
  if (!row) throw notFound(`Sandbox definition "${target}"`, LIST_SANDBOXES_HINT);
  return row;
}
