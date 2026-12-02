import { sql, type RawBuilder, type SqlBool } from "kysely";

/** The character `subjectMatches` escapes `like` wildcards with. Not a backslash, whose meaning in string literals differs between dialects and settings. */
const ESCAPE = "!";
/** The characters `like` treats specially here: its two wildcards and the escape character itself. */
const SPECIAL = new RegExp(`[${ESCAPE}%_]`, "g");

/**
 * The `get_activity` subject filter as a condition on `column`: an exact URI, or every URI under a
 * prefix when `subject` ends in `/` (`doc://arch/` for a whole collection, `task://` for every task).
 *
 * Both forms use `like` with the wildcards escaped, because that is what the `activity_subject_idx`
 * index serves on both dialects (migration `platform/0001_activity_subject`, decisions.md D28).
 * SQLite's `like` ignores ASCII case and Postgres's doesn't, so a second, case-sensitive comparison
 * makes both return the same rows: URIs match exactly as written.
 */
export function subjectMatches(column: string, subject: string): RawBuilder<SqlBool> {
  const ref = sql.ref(column);
  const escaped = subject.replace(SPECIAL, (c) => ESCAPE + c);
  if (!subject.endsWith("/")) return sql<SqlBool>`(${ref} like ${escaped} escape ${sql.lit(ESCAPE)} and ${ref} = ${subject})`;
  // substr counts characters (code points) on both dialects, not UTF-16 units.
  const length = [...subject].length;
  return sql<SqlBool>`(${ref} like ${escaped + "%"} escape ${sql.lit(ESCAPE)} and substr(${ref}, 1, ${length}) = ${subject})`;
}
