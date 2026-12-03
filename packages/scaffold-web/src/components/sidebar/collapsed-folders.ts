// Which sidebar folders are collapsed (TASKER-15): a per-browser convenience, so storage may fail.
const KEY = "scaffold.sidebar.collapsedFolders";

export function readCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function writeCollapsed(ids: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]));
  } catch {
    // Not kept; the folder still toggles for this page.
  }
}
