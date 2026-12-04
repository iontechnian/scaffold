// Which sidebar spaces are collapsed (SCAFF-1): ids of collapsed spaces, kept per browser like folders, so storage may fail.
const KEY = "scaffold.sidebar.collapsedSpaces";

export function readCollapsedSpaces(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeCollapsedSpaces(ids: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]));
  } catch {
    // Not kept; the space still toggles for this page.
  }
}

/** The set with one space collapsed, or expanded if it was collapsed. */
export function toggleSpace(collapsed: Set<string>, id: string): Set<string> {
  const next = new Set(collapsed);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** True when there are spaces and every one of them is collapsed. */
export function allCollapsed(collapsed: Set<string>, spaceIds: string[]): boolean {
  return spaceIds.length > 0 && spaceIds.every((id) => collapsed.has(id));
}

/** The heading button: expand every space when all are collapsed, otherwise collapse them all. */
export function toggleAllSpaces(collapsed: Set<string>, spaceIds: string[]): Set<string> {
  const next = new Set(collapsed);
  const expand = allCollapsed(collapsed, spaceIds);
  for (const id of spaceIds) {
    if (expand) next.delete(id);
    else next.add(id);
  }
  return next;
}

/** The collapsed ids of the spaces still listed, so deleted (or archived) spaces don't stay in storage. */
export function pruneSpaces(collapsed: Set<string>, spaceIds: string[]): Set<string> {
  const known = new Set(spaceIds);
  return new Set([...collapsed].filter((id) => known.has(id)));
}
