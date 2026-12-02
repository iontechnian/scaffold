/** Annotation presets for `registerTool`: a tool that only reads, and one that changes data without deleting it. */
export const read = { readOnlyHint: true, openWorldHint: false } as const;
export const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
