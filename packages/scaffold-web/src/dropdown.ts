/** The parts of a `<details>` dropdown the closing rules use, so they can be tested without a DOM. */
export interface DropdownElement {
  open: boolean;
  contains(node: unknown): boolean;
  querySelector(selector: "summary"): { focus(): void } | null;
}

/** A mouse press outside an open dropdown closes it. Returns whether it closed. */
export function closeOnOutsidePress(menu: DropdownElement | null, target: unknown): boolean {
  if (!menu?.open || menu.contains(target)) return false;
  menu.open = false;
  return true;
}

/**
 * Escape closes an open dropdown and gives focus back to its toggle. Returns whether it handled the key,
 * so the caller stops it there (the menu, not the drawer or dialog behind it).
 */
export function closeOnEscape(menu: DropdownElement | null, key: string): boolean {
  if (key !== "Escape" || !menu?.open) return false;
  menu.open = false;
  menu.querySelector("summary")?.focus();
  return true;
}
