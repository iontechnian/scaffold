// Pure helpers for custom prompt bodies: `{{name}}` placeholders, found and filled in one pass.

/** Anything that looks like a placeholder, so `{{Task}}` or `{{ task }}` are checked, not left as text. */
const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** The distinct placeholder names in a body, in order of first use. */
export function placeholders(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]!))];
}

/** Fills every placeholder in one pass (so a value containing `{{x}}` stays as given); unknown or missing ones render empty. */
export function renderTemplate(body: string, values: Record<string, string | undefined>): string {
  return body.replace(PLACEHOLDER, (_, name: string) => (Object.hasOwn(values, name) ? (values[name] ?? "") : ""));
}
