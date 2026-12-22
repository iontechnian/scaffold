import type { Effort } from "../config/runner-config.js";

// Paths that mean storage, migrations, auth or permissions (decisions.md D76 (3)).
const SENSITIVE = [/(^|\/)db\//, /(^|\/)migrations?\//, /\.repository\.ts$/, /(^|\/)auth[\w.-]*\.ts$/, /token/i, /(^|\/|-)roles?[\w.-]*\.ts$/, /permission/i, /secret/i];

/**
 * The review's effort (decisions.md D76 (3)): `low` for a re-review after a follow-up (it checks only
 * the fixes and new commits), `high` when the diff touches storage, migrations, auth or permissions,
 * `medium` otherwise. A fixed setting (`SCAFFOLD_RUNNER_REVIEW_EFFORT`) overrides the first review's.
 * `/code-review medium` runs the high recipe at medium reasoning effort (D93), so its prompt says "high effort".
 */
export function reviewEffort(paths: string[], reReview: boolean, fixed: Effort | null = null): Effort {
  if (reReview) return "low";
  if (fixed) return fixed;
  return paths.some((p) => SENSITIVE.some((re) => re.test(p))) ? "high" : "medium";
}
