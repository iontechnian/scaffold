import { ActivityLogger } from "../entities/activity/activity-logger.js";
import type { ActivitySubjectResolver } from "../entities/activity/activity-subject-resolver.js";
import { ActivityService } from "../entities/activity/activity.service.js";
import type { ActorScope } from "../entities/actor/actor-scope.js";
import { ActorRepository } from "../entities/actor/actor.repository.js";
import { ActorService } from "../entities/actor/actor.service.js";
import { CliLoginRepository } from "../entities/cli-login/cli-login.repository.js";
import { CliLoginService } from "../entities/cli-login/cli-login.service.js";
import { SessionRepository } from "../entities/session/session.repository.js";
import { SessionService } from "../entities/session/session.service.js";
import { SignInAttemptRepository } from "../entities/session/sign-in-attempt.repository.js";
import { TokenAccessService } from "../entities/token/token-access.service.js";
import { TokenRepository } from "../entities/token/token.repository.js";
import { TokenService } from "../entities/token/token.service.js";
import { UserRepository } from "../entities/user/user.repository.js";
import { UserService } from "../entities/user/user.service.js";
import type { LinkRegistry } from "../links/link-registry.js";
import { asPlatformDb } from "../shared/db.js";
import type { Root } from "./root.js";

/**
 * The platform's own services for one scope, wired with constructor injection like a module's
 * `container.ts`. They sit beside every module's services in `scaffold.services`, and each module's
 * `createServices` receives them so it can depend on them (Tasker's overview lists actors; its task
 * detail reads activity). `subjects` comes from the module that labels activity (Tasker); `links` is
 * the registry `Scaffold.open` built from every module's resolvers, the same object in every scope;
 * `sharedPersonas` are every module's `sharedPersonas`.
 */
export function createPlatformServices(root: Root<any>, scope: ActorScope, subjects: ActivitySubjectResolver, links: LinkRegistry, sharedPersonas: ReadonlySet<string> = new Set()) {
  const db = asPlatformDb(root.db);
  const { clock, ids } = root;
  const activity = new ActivityLogger(scope, clock, ids, links);
  const actorRepo = new ActorRepository(clock, sharedPersonas);
  const tokenRepo = new TokenRepository();
  const tokens = new TokenService(db, scope, actorRepo, tokenRepo, activity, clock, ids);
  const userRepo = new UserRepository();
  const sessionRepo = new SessionRepository();
  const loggerFor = (other: ActorScope) => new ActivityLogger(other, clock, ids, links);
  const tokensFor = (other: ActorScope) => new TokenService(db, other, actorRepo, tokenRepo, loggerFor(other), clock, ids);
  return {
    actors: new ActorService(db, scope, actorRepo, activity, clock),
    tokens,
    tokenAccess: new TokenAccessService(db, scope, actorRepo, tokenRepo, tokens, activity, clock),
    users: new UserService(db, scope, userRepo, sessionRepo, actorRepo, activity, clock),
    sessions: new SessionService(db, scope, sessionRepo, userRepo, new SignInAttemptRepository(), activity, loggerFor, clock),
    cliLogins: new CliLoginService(db, scope, new CliLoginRepository(), userRepo, activity, tokensFor, clock),
    activity: new ActivityService(db, scope, subjects, links),
    links,
  };
}

export type PlatformServices = ReturnType<typeof createPlatformServices>;
