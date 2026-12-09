import type { PrBadgeState } from "../../task-pull-requests/pr-display";

// GitHub's pull request glyphs, drawn on the app's 24px stroke grid: open, draft, merged and closed.
const PATHS: Record<PrBadgeState, string> = {
  open: "M6 9v12M13 6h3a2 2 0 0 1 2 2v7",
  draft: "M6 9v12M18 6v-1M18 11v-1",
  merged: "M6 21V9a9 9 0 0 0 9 9",
  closed: "M6 9v12M18 11.5V15M21 3l-6 6M21 9l-6-6",
};

/** A pull request's state as GitHub draws it: two commits and the branch between them, coloured by the caller. */
export function PrIcon({ state, size = 14 }: { state: PrBadgeState; size?: number }) {
  return (
    <svg className="pr-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="6" cy="6" r="3" />
      <circle cx="18" cy="18" r="3" />
      <path d={PATHS[state]} />
    </svg>
  );
}
