import type { HostIo } from "./host-io.js";

/**
 * `scaffold server migrate`: brings the database up to date with every module's migrations (opening
 * it does) and stops, e.g. before starting a new version; the server also migrates when it starts.
 */
export async function runMigrate(io: HostIo): Promise<void> {
  const svc = await io.open();
  try {
    io.out(`Database ${svc.location} is up to date with every module's migrations.`);
  } finally {
    await svc.close();
  }
}
