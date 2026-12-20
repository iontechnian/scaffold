// `scaffold-admin sandbox ...`: sandbox definitions (RUN-9, docs/suite/runner.md §2, decisions.md D83),
// read from and written as JSON files, e.g. the repo's own sandbox/definition.json. Kept apart from
// admin.ts so the CLI's groups stay one dispatch line each there.
import { ScaffoldError } from "@scaffold/platform-core";
import { applySandboxShape, type SandboxApplyDTO, type SandboxDTO, type SandboxTaskerServices, type Services } from "@scaffold/runner-core";
import { z, type ZodRawShape } from "zod";

export const SANDBOX_USAGE = `  scaffold-admin sandbox list                    Sandbox definitions, their versions and what they clone
  scaffold-admin sandbox show <NAME>             One definition, as JSON (every runner setting filled in)
  scaffold-admin sandbox apply --file def.json   Store a definition from a JSON file with name, and any of
      description, spaces, repos, image, toolchain, setup, allowlist, secrets (names only) and
      settings, e.g. --file sandbox/definition.json (the scaffold repo's own): creates it (version 1),
      or makes the stored one match the file exactly (a field or setting left out goes back to its
      default; edits made since over the web app are overwritten) and prints what changed, or
      "unchanged". Add "expected_version" to refuse if it changed since you read it.
      Use --file - (or pipe without --file) to read stdin.`;

type Out = (line: string) => void;
const HINT = "Use sandbox list, sandbox show <NAME> or sandbox apply --file <definition>.json.";

/** The file's JSON, checked against the shape with unknown fields refused, so a typo isn't silently dropped. */
function parseFile<S extends ZodRawShape>(text: string, shape: S, what: string) {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new ScaffoldError("VALIDATION", `The ${what} file is not JSON: ${(e as Error).message}`, "Pass a JSON object, e.g. sandbox/definition.json.");
  }
  const parsed = z.object(shape).strict().safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(file)"}: ${i.message}`).join("; ");
    throw new ScaffoldError("VALIDATION", `The ${what} file is not valid: ${issues}.`, `Fields: ${Object.keys(shape).join(", ")}. See scaffold-admin --help.`);
  }
  return parsed.data;
}

const summary = (s: SandboxDTO) => `${s.name} version ${s.version}: clones ${s.clone.length ? s.clone.join(", ") : "(nothing)"}`;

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
  if (r.outcome === "created") return `Created sandbox definition ${summary(r.sandbox)}.`;
  if (r.outcome === "unchanged") return `${r.sandbox.name} v${r.sandbox.version}: unchanged`;
  return `${r.sandbox.name} v${r.from_version} -> v${r.sandbox.version}: ${Object.entries(r.changes).map(([f, c]) => describeChange(f, c)).join("; ")}`;
}

/** Runs `sandbox <cmd> ...`; `args` are the words after `sandbox`. */
export async function runSandboxCommand(
  svc: { services: Pick<Services, "sandboxes"> & SandboxTaskerServices },
  args: readonly (string | undefined)[],
  opts: { readBody: () => Promise<string> },
  out: Out = console.log,
): Promise<void> {
  const [cmd, name, extra] = args;
  const sandboxes = svc.services.sandboxes;
  if (cmd === "list" && !name) {
    const all = await sandboxes.list(svc.services);
    if (!all.length) return out("No sandbox definitions yet (scaffold-admin sandbox apply --file <definition>.json).");
    for (const s of all) out(`${s.name.padEnd(20)} v${String(s.version).padEnd(5)} clones ${s.clone.length ? s.clone.join(", ") : "(nothing)"}  updated ${s.updated_at.slice(0, 16)} by ${s.updated_by}`);
  } else if (cmd === "show" && name && !extra) {
    out(JSON.stringify(await sandboxes.get(svc.services, name), null, 2));
  } else if (cmd === "apply" && !name) {
    out(describeApply(await sandboxes.apply(svc.services, parseFile(await opts.readBody(), applySandboxShape, "definition"))));
  } else if (cmd === "create" || cmd === "update") {
    // Replaced by apply (RUN-20, decisions.md D90).
    throw new ScaffoldError("VALIDATION", `sandbox ${cmd} is gone: use sandbox apply.`, "scaffold-admin sandbox apply --file <definition>.json creates the definition or makes the stored one match the file (decisions.md D90).");
  } else {
    const known = cmd === "list" || cmd === "show" || cmd === "apply";
    const needsName = cmd === "show" && !name;
    throw new ScaffoldError(
      "VALIDATION",
      needsName ? `sandbox ${cmd} needs <NAME>.` : known ? `sandbox ${cmd}: unexpected "${extra ?? name}".` : `Unknown command: sandbox ${args.filter(Boolean).join(" ")}`.trim(),
      HINT,
    );
  }
}
