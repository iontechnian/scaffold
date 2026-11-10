import type { StatusCategory } from "../../api";
import { CATEGORY_LABEL } from "../../util";

/** Every status category, in the order the settings' category selects list them. */
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as StatusCategory[];
