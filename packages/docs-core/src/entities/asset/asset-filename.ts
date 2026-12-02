import { invalid } from "@scaffold/platform-core";

/** A file's name as given, without any directory part; VALIDATION when nothing usable is left. */
export function assetFilename(raw: string): string {
  const name = raw.trim().split(/[\\/]/).pop()!.trim();
  if (!name || name === "." || name === ".." || /[\u0000-\u001f\u007f]/.test(name) || name.length > 255) {
    throw invalid(`"${raw}" isn't a usable filename.`, 'Pass the file\'s name without control characters, at most 255 characters, e.g. "screenshot.png".');
  }
  return name;
}
