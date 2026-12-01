import { invalid } from "@scaffold/platform-core";

export function normalizeActorId(raw: string): string {
  const id = raw.trim().toLowerCase().replace(/\s+/g, "-");
  if (!/^[a-z0-9][a-z0-9._@-]{0,63}$/.test(id)) {
    throw invalid(`Invalid actor id "${raw}".`, "Actor ids are short handles like \"elly\" or \"claude-code\" (letters, digits, . _ - @).");
  }
  return id;
}
