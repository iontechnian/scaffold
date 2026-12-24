import type { SandboxApplyDTO, SandboxDTO } from "@scaffold/runner-core";
import { seg } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const SANDBOX_USAGE = `  scaffold sandbox list                     Sandbox definitions, their versions and what they clone
  scaffold sandbox show <NAME>              One definition, as JSON (every runner setting filled in)
  scaffold sandbox apply [--file def.json]  Store a definition from a JSON file (admins only; stdin with --file -
      or none) with name, and any of description, spaces, repos, image, toolchain, setup, allowlist,
      secrets (names only) and settings, e.g. --file sandbox/definition.json: creates it (version 1), or
      makes the stored one match the file exactly (a field or setting left out goes back to its default)
      and prints what changed, or "unchanged". Add "expected_version" to refuse if it changed since you
      read it. Unknown fields are refused. (PUT /api/sandboxes/<name>, decisions.md D90)`;

const clones = (s: SandboxDTO) => (s.clone.length ? s.clone.join(", ") : "(nothing)");

const shown = (v: unknown) => (v === null || v === undefined ? "none" : typeof v === "string" ? v : JSON.stringify(v));

/** One changed field, for `apply`'s line: lists as +added -removed, settings and the rest as before -> after. */
function describeChange(field: string, [was, now]: [unknown, unknown]): string {
  if (Array.isArray(was) && Array.isArray(now)) {
    const parts = [...now.filter((x) => !was.includes(x)).map((x) => `+${shown(x)}`), ...was.filter((x) => !now.includes(x)).map((x) => `-${shown(x)}`)];
    return `${field} ${parts.length ? parts.join(" ") : "reordered"}`;
  }
  if (field === "settings") {
    const a = (was ?? {}) as Record<string, unknown>;
    const b = (now ?? {}) as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
    return `settings ${keys.map((k) => `${k} ${k in a ? shown(a[k]) : "unset"} -> ${k in b ? shown(b[k]) : "unset"}`).join(", ")}`;
  }
  if (field === "description") return "description changed";
  return `${field} ${shown(was)} -> ${shown(now)}`;
}

/** What `apply` prints: `scaffold v2 -> v3: allowlist +storage.googleapis.com`, `scaffold v3: unchanged`, or the created one. */
export function describeApply(r: SandboxApplyDTO): string {
  if (r.outcome === "created") return `Created sandbox definition ${r.sandbox.name} version ${r.sandbox.version}: clones ${clones(r.sandbox)}.`;
  if (r.outcome === "unchanged") return `${r.sandbox.name} v${r.sandbox.version}: unchanged`;
  return `${r.sandbox.name} v${r.from_version} -> v${r.sandbox.version}: ${Object.entries(r.changes)
    .map(([f, c]) => describeChange(f, c as [unknown, unknown]))
    .join("; ")}`;
}

/** The definition file: a JSON object with its name, which names the PUT; the server checks the rest strictly. */
function parseDefinition(text: string): { name: string } & Record<string, unknown> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new ApiError("VALIDATION", `The definition file is not JSON: ${(e as Error).message}`, "Pass a JSON object, e.g. sandbox/definition.json.");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new ApiError("VALIDATION", "The definition file isn't a JSON object.", "Pass a JSON object, e.g. sandbox/definition.json.");
  const name = (json as { name?: unknown }).name;
  if (typeof name !== "string" || !name.trim()) throw new ApiError("VALIDATION", "The definition file has no name.", 'Add "name", e.g. { "name": "scaffold", ... }.');
  return json as { name: string } & Record<string, unknown>;
}

/** `scaffold sandbox list | show | apply` over `/api/sandboxes` (RUN-9, D90, PLAT-20). */
export async function runSandboxCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  if (cmd === "list" && rest.length === 0) {
    const all = await (await ctx.client()).get<SandboxDTO[]>("/api/sandboxes");
    ctx.print(all, () =>
      all.length
        ? table(all.map((s) => ({ name: s.name, version: s.version, clones: clones(s), updated: minute(s.updated_at), by: s.updated_by })))
        : "No sandbox definitions yet (scaffold sandbox apply --file <definition>.json).",
    );
  } else if (cmd === "show" && rest.length === 1) {
    const s = await (await ctx.client()).get<SandboxDTO>(`/api/sandboxes/${seg(rest[0]!)}`);
    ctx.io.out(JSON.stringify(s, null, 2));
  } else if (cmd === "apply" && rest.length === 0) {
    const definition = parseDefinition(await ctx.readText());
    const r = await (await ctx.client()).put<SandboxApplyDTO>(`/api/sandboxes/${seg(definition.name.trim())}`, definition);
    ctx.print(r, () => describeApply(r));
  } else return false;
  return true;
}
