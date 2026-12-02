import type { Route, ViewKind } from "./route";

/** A top-level part of the app in the sidebar: one per tool (Tasks now; Docs next). */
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

/** Every section, in sidebar order. A tool adds its own, one line each, with its views in `route.ts`. */
export const SECTIONS: readonly Section[] = [
  { id: "tasks", label: "Tasks", icon: "check", views: ["all", "mine", "space", "activity", "settings"], home: { view: "all", space: undefined, list: undefined } },
];

export const sectionOf = (route: Route): Section | undefined => SECTIONS.find((s) => s.views.includes(route.view));
