export interface PlaybookDTO {
  name: string;
  title: string;
  /** Space key the resolved text belongs to, or null for instance-wide/built-in. */
  space: string | null;
  /** Where the text came from: a space override, the instance override, or the built-in default. */
  source: "space" | "instance" | "builtin";
  body: string;
  updated_by: string | null;
  updated_at: string | null;
}
