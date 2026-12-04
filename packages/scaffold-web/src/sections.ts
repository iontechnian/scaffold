import type { Route, ViewKind } from "./route";

/** A top-level part of the app in the sidebar: one per tool. */
export interface Section {
  id: string;
  label: string;
  /** An `Icon` name. */
  icon: string;
  /** The views that belong to it; the section of the current view is highlighted. */
  views: readonly ViewKind[];
  /** Where clicking it goes. */
  home: Partial<Route>;
}

/**
 * Every section, in sidebar order. A tool adds its own, one line each, with its views in `route.ts`.
 * Docs has none since SCAFF-6: collections sit in their spaces' trees, so tasks and docs share one
 * section. With a single section the tabs aren't shown (`SectionNav`).
 */
export const SECTIONS: readonly Section[] = [
  { id: "spaces", label: "Spaces", icon: "check", views: ["all", "mine", "space", "activity", "settings", "docs"], home: { view: "all", space: undefined, list: undefined, collection: undefined, doc: undefined, section: undefined, asset: undefined } },
];

export const sectionOf = (route: Route): Section | undefined => SECTIONS.find((s) => s.views.includes(route.view));
