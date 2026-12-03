/** One process setting as it applies to a space (or the instance). */
export interface ProcessSettingDTO {
  name: string;
  value: boolean;
  /** Where the value came from: a space override, the instance override, or the default. */
  source: "space" | "instance" | "default";
  description: string;
  updated_by: string | null;
  updated_at: string | null;
}

/** A space's (or the instance's) process settings, as GET /api/spaces/:key/process returns them. */
export interface ProcessSettingsDTO {
  /** The space key, or null for the instance. */
  space: string | null;
  settings: ProcessSettingDTO[];
}
