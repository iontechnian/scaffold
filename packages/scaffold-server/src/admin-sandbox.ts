// `scaffold-admin sandbox ...`: sandbox definitions (RUN-9, docs/suite/runner.md §2, decisions.md D83),
// read from and written as JSON files, e.g. the repo's own sandbox/definition.json. Kept apart from
// admin.ts so the CLI's groups stay one dispatch line each there.
import { ScaffoldError } from "@scaffold/platform-core";
import { createSandboxShape, updateSandboxShape, type SandboxDTO, type SandboxTaskerServices, type Services } from "@scaffold/runner-core";
import { z, type ZodRawShape } from "zod";

export const SANDBOX_USAGE = `  scaffold-admin sandbox list                    Sandbox definitions, their versions and what they clone
  scaffold-admin sandbox show <NAME>             One definition, as JSON (every runner setting filled in)
  scaffold-admin sandbox create --file def.json  Create a definition (version 1) from a JSON file with
      name, and any of description, spaces, repos, image, toolchain, setup, allowlist, secrets
      (names only) and settings, e.g. --file sandbox/definition.json (the scaffold repo's own)
  scaffold-admin sandbox update <NAME> --file changes.json
      Edit one: each field in the file replaces the stored one, settings are merged (null resets
      one to its default); add "expected_version" to refuse if it changed since you read it.
      Use --file - (or pipe without --file) to read stdin.`;

type Out = (line: string) => void;
const HINT = "Use sandbox list, sandbox show <NAME>, sandbox create --file <definition>.json or sandbox update <NAME> --file <changes>.json.";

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
    if (!all.length) return out("No sandbox definitions yet (scaffold-admin sandbox create --file <definition>.json).");
    for (const s of all) out(`${s.name.padEnd(20)} v${String(s.version).padEnd(5)} clones ${s.clone.length ? s.clone.join(", ") : "(nothing)"}  updated ${s.updated_at.slice(0, 16)} by ${s.updated_by}`);
  } else if (cmd === "show" && name && !extra) {
    out(JSON.stringify(await sandboxes.get(svc.services, name), null, 2));
  } else if (cmd === "create" && !name) {
    const s = await sandboxes.create(svc.services, parseFile(await opts.readBody(), createSandboxShape, "definition"));
    out(`Created sandbox definition ${summary(s)}.`);
  } else if (cmd === "update" && name && !extra) {
    const s = await sandboxes.update(svc.services, name, parseFile(await opts.readBody(), updateSandboxShape, "changes"));
    out(`Sandbox definition ${summary(s)}.`);
  } else {
    const known = cmd === "list" || cmd === "show" || cmd === "create" || cmd === "update";
    const needsName = (cmd === "show" || cmd === "update") && !name;
    throw new ScaffoldError(
      "VALIDATION",
      needsName ? `sandbox ${cmd} needs <NAME>.` : known ? `sandbox ${cmd}: unexpected "${extra ?? name}".` : `Unknown command: sandbox ${args.filter(Boolean).join(" ")}`.trim(),
      HINT,
    );
  }
}
