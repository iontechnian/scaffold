import { CLOSED_CATEGORIES } from "./status-category.js";

/** done and cancelled are closed; everything else is open work. */
export const isClosed = (category: string) => (CLOSED_CATEGORIES as readonly string[]).includes(category);
