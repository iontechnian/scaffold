import { invalid } from "../../shared/errors.js";
import { parseJson } from "../../shared/json.js";
import type { CustomFieldsTable } from "./custom-field.table.js";
import type { FieldValue } from "./field-type.js";

/** A stored value as returned in DTOs: numbers as JSON numbers, everything else as text. */
export function fieldValueOut(type: string, value: string): FieldValue {
  return type === "number" ? Number(value) : value;
}

/** Trim select options and reject empty or duplicate (case-insensitive) ones. */
export function cleanOptions(options: string[]): string[] {
  const out: string[] = [];
  for (const raw of options) {
    const o = raw.trim();
    if (!o) throw invalid("Select options can't be empty.", "Remove the empty option.");
    if (out.some((x) => x.toLowerCase() === o.toLowerCase())) throw invalid(`Duplicate select option "${o}".`, "Options must be unique (case-insensitive).");
    out.push(o);
  }
  return out;
}

const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validate a raw value for a field and return its stored text form, or null to clear it. */
export function normalizeFieldValue(f: CustomFieldsTable, raw: string | number): string | null {
  switch (f.type) {
    case "number": {
      const n = typeof raw === "number" ? raw : NUMBER_RE.test(raw.trim()) ? Number(raw.trim()) : NaN;
      if (!Number.isFinite(n)) throw invalid(`"${raw}" is not a number (field "${f.name}").`, "Pass a number such as 3 or 2.5, or null to clear it.");
      return String(n); // canonical: "3", "2.5", "1e+21"; String(-0) is "0"
    }
    case "date": {
      const s = String(raw).trim();
      const hint = 'Use "YYYY-MM-DD" (e.g. "2026-11-20") or a full ISO datetime (e.g. "2026-11-20T17:00:00Z"), or null to clear it.';
      const m = DATE_RE.exec(s);
      if (m) {
        const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
        const date = new Date(Date.UTC(y, mo - 1, d));
        if (date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d) return s;
      } else if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T/.test(s)) {
        const date = new Date(s);
        if (!Number.isNaN(date.getTime())) return date.toISOString();
      }
      throw invalid(`"${raw}" is not a valid date (field "${f.name}").`, hint);
    }
    case "select": {
      const s = String(raw).trim();
      const options = parseJson<string[]>(f.options) ?? [];
      const match = options.find((o) => o.toLowerCase() === s.toLowerCase());
      if (!match) {
        throw invalid(`"${raw}" is not an option of "${f.name}".`, `Valid options: ${options.map((o) => `"${o}"`).join(", ")}. Add new ones with update_field (options).`);
      }
      return match;
    }
    default: {
      const s = String(raw).trim();
      if (s.length > 2000) throw invalid(`Value for "${f.name}" is too long (max 2000 characters).`, "Put long text in the description instead.");
      return s || null;
    }
  }
}
