import { Kysely } from "kysely";
import { createDatabase, describeDatabase, resolveDatabaseUrl } from "../db/connection.js";
import { migrateToLatest, migrationPasses } from "../db/migrate.js";
import { platformMigrations } from "../db/migrations/index.js";
import { tableExists } from "../db/table-exists.js";
import { NoActivitySubjects } from "../entities/activity/no-activity-subjects.js";
import type { ActivitySubjectResolver } from "../entities/activity/activity-subject-resolver.js";
import type { Actor } from "../entities/actor/actor.dto.js";
import { normalizeActorId } from "../entities/actor/actor-id.js";
import type { ActorKind } from "../entities/actor/actor-kind.js";
import { ActorScope } from "../entities/actor/actor-scope.js";
import type { Role } from "../entities/actor/role.js";
import type { SessionIdentity } from "../entities/session/session.dto.js";
import { systemClock } from "../shared/clock.js";
import type { Db } from "../shared/db.js";
import { ScaffoldError } from "../shared/errors.js";
import { defaultIdGenerator } from "../shared/ids.js";
import { LinkRegistry } from "../links/link-registry.js";
import { mergeServices } from "./merge-services.js";
import { OfflineDialect } from "./offline-dialect.js";
import { createPlatformServices, type PlatformServices } from "./platform-services.js";
import type { Root } from "./root.js";
import type { ComposableModule, ScaffoldModule } from "./scaffold-module.js";

/** Who is acting: an actor id plus, for a new actor, its kind and display name. */
export interface ActorInput {
  id: string;
  kind?: ActorKind;
  display_name?: string | null;
}

export interface ScaffoldOpenOptions<M extends readonly ComposableModule[]> {
  /** Every module to load, needs already supplied (`withNeeds`). Tasker must be one of them for now (decisions.md D23). */
  modules: M;
  /** "postgres://user:pass@host/db"; defaults to SCAFFOLD_DATABASE_URL (or the old TASKER_DATABASE_URL). */
  databaseUrl?: string;
  actor: ActorInput;
  /** Record `actor` in the actors table (default true). The HTTP server's base handle in token mode skips this. */
  register?: boolean;
}

type ServicesOf<M> = M extends ScaffoldModule<infer S, any> ? S : never;
type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;
/** `scaffold.services` for a set of modules: the platform's services plus every module's. */
export type ComposedServices<M extends readonly ComposableModule[]> = PlatformServices & UnionToIntersection<ServicesOf<M[number]>>;

/** What every scope of one opened database shares. */
interface Opened {
  root: Root<any>;
  modules: readonly ComposableModule[];
  subjects: ActivitySubjectResolver;
  links: LinkRegistry;
  /** Every module's `sharedPersonas`. */
  sharedPersonas: ReadonlySet<string>;
}

function toActor(a: ActorInput): Actor {
  return { id: normalizeActorId(a.id), kind: a.kind ?? "human", display_name: a.display_name ?? null };
}

/**
 * The suite's entry point (docs/suite/platform.md §3): opens the database, runs the platform's and
 * every module's migrations, and binds a scope to the actor making the calls. `services` holds the
 * platform's services (`actors`, `tokens`, `tokenAccess`, `users`, `sessions`, `activity`, `links`) and each module's, merged under their own
 * keys. `as`, `actingAs`, `authenticate` and `authenticateSession` return a handle for another actor on the same database.
 */
export class Scaffold<S extends object = PlatformServices> {
  /** This scope's services, from the platform and every module. Adapters call these directly. */
  readonly services: S;

  private constructor(
    private readonly opened: Opened,
    private readonly scope: ActorScope,
  ) {
    const { root, modules, subjects, links, sharedPersonas } = opened;
    const platform = createPlatformServices(root, scope, subjects, links, sharedPersonas);
    const parts = [{ name: "platform", services: platform as object }];
    for (const m of modules) parts.push({ name: `module "${m.name}"`, services: m.createServices(root, scope, {}, platform) });
    this.services = mergeServices(parts) as S;
  }

  static async open<const M extends readonly ComposableModule[]>(opts: ScaffoldOpenOptions<M>): Promise<Scaffold<ComposedServices<M>>> {
    const names = ["platform", ...opts.modules.map((m) => m.name)];
    const repeated = names.find((n, i) => names.indexOf(n) !== i);
    if (repeated === "platform") throw new ScaffoldError("CONFLICT", 'The module name "platform" is reserved.', "Give the module another name; platform-core's own migrations and services use this one.");
    if (repeated) throw new ScaffoldError("CONFLICT", `Module "${repeated}" is loaded twice.`, "Pass each module once in Scaffold.open({ modules }).");
    const sources = [{ name: "platform", migrations: platformMigrations }, ...opts.modules];
    migrationPasses(sources); // throws on a misnamed or repeated migration before connecting
    // Building one scope against a database that never connects checks the service keys, the
    // activity subjects and the link schemes before anything is opened, so a bad module set never
    // connects. Services do no I/O in their constructors, so this is cheap.
    const config = resolveDatabaseUrl(opts.databaseUrl);
    const offline = new Kysely<any>({ dialect: new OfflineDialect() });
    const probe: Root<any> = { db: offline, location: "(not opened)", database: config, clock: systemClock, ids: defaultIdGenerator };
    const offlineOpened: Opened = { root: probe, modules: opts.modules, subjects: activitySubjects(probe, opts.modules), links: new LinkRegistry(offline, opts.modules), sharedPersonas: sharedPersonasOf(opts.modules) };
    new Scaffold(offlineOpened, new ActorScope(toActor(opts.actor), null, "admin"));

    const db = await createDatabase<any>(config);
    try {
      const root: Root<any> = { db, location: describeDatabase(config), database: config, clock: systemClock, ids: defaultIdGenerator };
      const opened: Opened = { root, modules: opts.modules, subjects: activitySubjects(root, opts.modules), links: new LinkRegistry(db, opts.modules), sharedPersonas: sharedPersonasOf(opts.modules) };
      const scaffold = new Scaffold<ComposedServices<M>>(opened, new ActorScope(toActor(opts.actor), null, "admin"));
      await migrateToLatest(db, sources);
      if (opts.register !== false) {
        if (!(await tableExists(db, "actors"))) {
          throw new ScaffoldError(
            "VALIDATION",
            "Cannot record the actor: no loaded module creates the platform's tables (actors, api_tokens, activity).",
            "Load taskerModule, whose migrations create them (decisions.md D23), or pass register: false.",
          );
        }
        await scaffold.services.actors.registerSelf();
      }
      return scaffold;
    } catch (err) {
      await db.destroy();
      throw err;
    }
  }

  /** The shared handle, typed with the platform's tables; a module narrows it to its own `DB`. */
  get db(): Db<any> {
    return this.opened.root.db;
  }
  get location(): string {
    return this.opened.root.location;
  }
  get actor(): Actor {
    return this.scope.actor;
  }
  /** Set when acting as a persona: the identity of the underlying connection. */
  get via(): string | null {
    return this.scope.via;
  }
  /** Label used in human-readable activity summaries. */
  get who(): string {
    return this.scope.who;
  }
  /** What the caller may do (decisions.md D48): the token's role, `admin` for `open` and `as`; personas keep it. */
  get role(): Role {
    return this.scope.role;
  }

  /**
   * Same database, different acting identity (e.g. per HTTP request). Records the actor as seen.
   * Trusted code only (the CLI, `SCAFFOLD_AUTH=none`, tests): the new handle is an admin's (D48).
   */
  async as(actor: ActorInput): Promise<Scaffold<S>> {
    const next = new Scaffold<S>(this.opened, new ActorScope(toActor(actor), null, "admin"));
    await this.platform(next).actors.registerSelf();
    return next;
  }

  /**
   * Act as a registered agent persona (e.g. "reviewer") for subsequent calls, while recording this
   * handle's identity as `via`. Only agents can be impersonated: never humans, so an agent can't
   * post as the user. Passing undefined, or this handle's own id, returns this handle unchanged.
   */
  async actingAs(personaId: string | undefined | null): Promise<Scaffold<S>> {
    const persona = await this.platform(this).actors.resolvePersona(personaId);
    if (!persona) return this;
    return new Scaffold<S>(this.opened, new ActorScope(persona, this.scope.via ?? this.scope.actor.id, this.scope.role));
  }

  /** Resolve a bearer token to a handle acting as its actor with its role, or null if unknown/revoked. */
  async authenticate(secret: string): Promise<Scaffold<S> | null> {
    const caller = await this.platform(this).tokens.authenticate(secret);
    return caller ? new Scaffold<S>(this.opened, new ActorScope(caller.actor, null, caller.role)) : null;
  }

  /**
   * Resolve a session cookie's id to a handle acting as its user with the user's role (decisions.md
   * D87 (6)), plus the session's expiry, or null if it is unknown, expired or its user is disabled.
   */
  async authenticateSession(sessionId: string): Promise<{ scaffold: Scaffold<S>; session: SessionIdentity } | null> {
    const session = await this.platform(this).sessions.authenticate(sessionId);
    return session ? { scaffold: new Scaffold<S>(this.opened, new ActorScope(session.actor, null, session.role)), session } : null;
  }

  async close(): Promise<void> {
    await this.opened.root.db.destroy();
  }

  /** `S` always includes the platform's services; this states it for the compiler. */
  private platform(s: Scaffold<S>): PlatformServices {
    return s.services as unknown as PlatformServices;
  }
}

/** The one module that labels activity with tasks and spaces (Tasker), or none. PLAT-4 generalises this. */
function sharedPersonasOf(modules: readonly ComposableModule[]): ReadonlySet<string> {
  return new Set(modules.flatMap((m) => m.sharedPersonas ?? []).map(normalizeActorId));
}

function activitySubjects(root: Root<any>, modules: readonly ComposableModule[]): ActivitySubjectResolver {
  const providers = modules.filter((m) => m.activitySubjects);
  if (providers.length > 1) {
    throw new ScaffoldError(
      "CONFLICT",
      `Modules ${providers.map((m) => `"${m.name}"`).join(" and ")} both provide activity subjects.`,
      "Only one module may provide activitySubjects until activity subjects are generalised (PLAT-4).",
    );
  }
  return providers[0]?.activitySubjects?.(root) ?? new NoActivitySubjects();
}
