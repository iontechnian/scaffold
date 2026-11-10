import { invalid } from "../../shared/errors.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import { parseJson } from "../../shared/json.js";
import type { ViewDTO } from "./view.dto.js";
import { viewFilters, type ViewFilters } from "./view.shapes.js";
import type { SavedViewsTable } from "./view.table.js";

export function viewName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw invalid("View name is empty.", 'Give the view a short name, e.g. "Needs review".');
  if (name.length > 80) throw invalid("View name is too long (max 80 characters).", "Use a shorter name.");
  if (name.includes("/")) throw invalid(`View name "${name}" contains "/".`, 'Leave out "/": it separates the space key from the name in "KEY/name" references.');
  return name;
}

/** Drop empty values so stored filters only hold what actually narrows the query. */
export function compactViewFilters(f: ViewFilters): ViewFilters {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === "string" && !v.trim()) continue;
    if (Array.isArray(v) && !v.length) continue;
    out[k] = typeof v === "string" ? v.trim() : v;
  }
  return out as ViewFilters;
}

/** Stored filters, re-validated so an outdated or hand-edited row can't break queries. */
export function storedViewFilters(text: string): ViewFilters {
  const parsed = viewFilters.safeParse(parseJson(text) ?? {});
  return parsed.success ? compactViewFilters(parsed.data) : {};
}

export function viewDto(r: SavedViewsTable & { space_key: string | null }): ViewDTO {
  return {
    id: r.id,
    name: r.name,
    space: r.scope === INSTANCE_SCOPE ? null : (r.space_key ?? null),
    filters: storedViewFilters(r.filters),
    position: Number(r.position),
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function describeViewFilters(f: ViewFilters): string {
  const parts = Object.entries(f).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  return parts.length ? parts.join("; ") : "no filters";
}
