import { invalid } from "../../shared/errors.js";
import { PLAYBOOK_NAMES, type PlaybookName } from "./builtin-playbooks.js";

export function playbookName(raw: string): PlaybookName {
  const n = raw.trim().toLowerCase();
  if ((PLAYBOOK_NAMES as string[]).includes(n)) return n as PlaybookName;
  throw invalid(`Unknown playbook "${raw}".`, `Valid playbooks: ${PLAYBOOK_NAMES.join(", ")}.`);
}
