// A scratch Postgres schema for one check step (the smoke test): created on `url`'s database, given
// back as a URL whose search_path is that schema, and dropped by `drop()`. Uses the worktree's own
// `pg` (a dependency of platform-core), so it runs after `npm ci`.
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";

export async function scratchSchema(root, url, prefix) {
  const pg = createRequire(join(root, "package.json"))("pg");
  const name = `${prefix}_${randomBytes(6).toString("hex")}`;
  const query = async (text) => {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      await client.query(text);
    } finally {
      await client.end();
    }
  };
  await query(`create schema "${name}"`);
  const scoped = new URL(url);
  scoped.searchParams.set("options", `-c search_path=${name}`);
  return { url: scoped.toString(), drop: () => query(`drop schema "${name}" cascade`) };
}
