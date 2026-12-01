/**
 * Public types, constants and input shapes of every entity: one line per entity.
 * (Table interfaces stay internal; the database type is `DB` in db/schema.ts.)
 *
 * The actor, token and activity entities live in platform-core since PLAT-2; their public names
 * are re-exported here so the adapters keep importing them from `@scaffold/tasker-core`.
 */
export {
  ACTOR_KINDS,
  actingAsShape,
  registerAgentShape,
  getActivityShape,
  ActorScope,
  ActorService,
  TokenService,
  ActivityService,
  ActivityLogger,
  describeChanges,
  type ActorKind,
  type Actor,
  type ActorDTO,
  type RegisterAgentInput,
  type AccessTokenDTO,
  type CreateTokenInput,
  type ActivityDTO,
  type ActivityEntry,
  type GetActivityInput,
  type ActivitySubjectResolver,
} from "@scaffold/platform-core";
export * from "./checklist/index.js";
export * from "./comment/index.js";
export * from "./custom-field/index.js";
export * from "./dependency/index.js";
export * from "./list/index.js";
export * from "./playbook/index.js";
export * from "./space/index.js";
export * from "./status/index.js";
export * from "./task/index.js";
export * from "./view/index.js";
