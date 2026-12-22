/**
 * @scaffold/platform-core: the shared layer every scaffold tool builds on (docs/suite/platform.md).
 * One export line per unit. Table interfaces stay internal, except through `PlatformDB`.
 */
export { ScaffoldError, TaskerError, notFound, invalid, type ScaffoldErrorCode, type TaskerErrorCode } from "./shared/errors.js";
export { newId, defaultIdGenerator, type IdPrefix, type IdGenerator } from "./shared/ids.js";
export { systemClock, type Clock } from "./shared/clock.js";
export { asPlatformDb, type Db } from "./shared/db.js";
export { isUniqueViolation, conflictOnDuplicate } from "./shared/unique-violation.js";
export { requireAdmin, requireOwnHuman } from "./shared/permissions.js";
export { SecretBox, SECRET_KEY_ENV } from "./shared/secret-box.js";
export type { PlatformDB } from "./db/schema.js";
export { normalizeDate } from "./shared/dates.js";
export { parseJson } from "./shared/json.js";
export { chunk } from "./shared/chunk.js";
export { sameSet } from "./shared/sets.js";
export { taskRef, isoDate, spaceRef, describedText } from "./shared/zod-primitives.js";
export {
  readEnv,
  envName,
  legacyEnvNotice,
  resetLegacyEnvUsage,
  ENV_PREFIX,
  LEGACY_ENV_PREFIX,
  DEFAULT_ENV_PREFIX,
} from "./shared/env.js";
export * from "./entities/index.js";
export { resolveDatabaseUrl, createDatabase, describeDatabase, type DatabaseConfig } from "./db/connection.js";
export { composeMigrations, migrateToLatest, migrationPasses, type MigrationSource } from "./db/migrate.js";
export { platformMigrations } from "./db/migrations/index.js";
export type { LinkResolver } from "./links/link-resolver.js";
export type { LinkTarget } from "./links/link-target.js";
export type { LinkDescription } from "./links/link-description.js";
export type { LinkForm } from "./links/link-form.js";
export { splitLink, type ParsedLink } from "./links/parsed-link.js";
export { UNCHECKED_SCHEMES } from "./links/unchecked-schemes.js";
export { LinkRegistry, type LinkOwner } from "./links/link-registry.js";
export { describeLinksShape, MAX_DESCRIBED_LINKS, type DescribeLinksInput } from "./links/link.shapes.js";
export type { Root } from "./scaffold/root.js";
export type { ScaffoldModule, ComposableModule } from "./scaffold/scaffold-module.js";
export { withNeeds } from "./scaffold/with-needs.js";
export { mergeServices } from "./scaffold/merge-services.js";
export { createPlatformServices, type PlatformServices } from "./scaffold/platform-services.js";
export { Scaffold, type ScaffoldOpenOptions, type ActorInput, type ComposedServices } from "./scaffold/scaffold.js";
