/**
 * @scaffold/platform-core: the shared layer every scaffold tool builds on (docs/suite/platform.md).
 * One export line per unit. Table interfaces stay internal, except through `PlatformDB`.
 */
export { ScaffoldError, TaskerError, notFound, invalid, type ScaffoldErrorCode, type TaskerErrorCode } from "./shared/errors.js";
export { newId, defaultIdGenerator, type IdPrefix, type IdGenerator } from "./shared/ids.js";
export { systemClock, type Clock } from "./shared/clock.js";
export { asPlatformDb, type Db } from "./shared/db.js";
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
