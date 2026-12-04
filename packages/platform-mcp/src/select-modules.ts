import { ScaffoldError } from "@scaffold/platform-core";
import { REQUIRED_MCP_MODULE, checkModules } from "./check-modules.js";
import type { McpModule } from "./mcp-module.js";

/**
 * The modules an MCP server exposes, picked by a filter such as `SCAFFOLD_MCP_MODULES` (decisions.md
 * D40): a comma-separated list of module names, matched without regard to case or surrounding
 * spaces. Undefined or blank means every module. The result keeps the order of `modules` (the order
 * clients list tools in), not the filter's.
 *
 * Checked up front, so a server fails at startup rather than on its first request: an unknown name
 * is a `VALIDATION` error naming the valid ones, and a filter without `tasker` is refused like any
 * module list without it (`checkModules`; the preamble names its tools, D23). `setting` names where
 * the filter came from, for the error message.
 *
 * `toolless` names modules that are loaded but have no MCP part yet (Diagram until diagram-mcp):
 * the filter may name them, so a list of every loaded module works, and they simply serve nothing.
 * They are dropped after the blank check, so a filter naming only them is still refused for
 * leaving out `tasker`.
 */
export function selectMcpModules<M extends Pick<McpModule<object>, "name">>(
  modules: readonly M[],
  filter: string | undefined,
  setting = "the MCP module filter",
  toolless: readonly string[] = [],
): M[] {
  const given = (filter ?? "").split(",").map((n) => n.trim().toLowerCase()).filter((n) => n !== "");
  if (given.length === 0) {
    checkModules(modules);
    return [...modules];
  }
  const skipped = toolless.map((n) => n.toLowerCase());
  const names = given.filter((n) => !skipped.includes(n));
  const valid = modules.map((m) => m.name.toLowerCase());
  const unknown = names.filter((n) => !valid.includes(n));
  if (unknown.length) {
    throw new ScaffoldError(
      "VALIDATION",
      `${setting} names ${unknown.length === 1 ? "an unknown module" : "unknown modules"}: ${unknown.map((n) => `"${n}"`).join(", ")}.`,
      `Valid modules: ${valid.join(", ")}${skipped.length ? ` (${skipped.join(", ")} also accepted, with no MCP tools yet)` : ""}. List them comma-separated (e.g. "${valid.join(",")}"), or leave ${setting} unset to serve every module.`,
    );
  }
  const required = REQUIRED_MCP_MODULE.toLowerCase();
  if (!names.includes(required)) {
    const other = valid.find((n) => n !== required);
    throw new ScaffoldError(
      "VALIDATION",
      `${setting} leaves out "${REQUIRED_MCP_MODULE}".`,
      `Include ${REQUIRED_MCP_MODULE} (e.g. "${REQUIRED_MCP_MODULE}${other ? `,${other}` : ""}"): the instructions preamble names its tools (register_agent, get_overview, get_activity), so every MCP server serves it (decisions.md D23).`,
    );
  }
  const picked = modules.filter((m) => names.includes(m.name.toLowerCase()));
  checkModules(picked);
  return picked;
}
