import { createDatabase, describeDatabase, resolveDatabaseUrl } from "./db/connection.js";
import { migrateToLatest } from "./db/migrate.js";
import { createServices, type Root, type Services } from "./container.js";
import { normalizeActorId } from "./entities/actor/actor-id.js";
import type { ActorKind } from "./entities/actor/actor-kind.js";
import { ActorScope } from "./entities/actor/actor-scope.js";
import type { Actor } from "./entities/actor/actor.dto.js";
import { systemClock } from "./shared/clock.js";
import type { Db } from "./shared/db.js";
import { defaultIdGenerator } from "./shared/ids.js";

export { normalizeActorId };

export interface OpenOptions {
  /** e.g. "sqlite:~/.scaffold/tasker/tasker.db" or "postgres://..."; defaults to SCAFFOLD_DATABASE_URL (or the old TASKER_DATABASE_URL). */
  databaseUrl?: string;
  actor: { id: string; kind?: ActorKind; display_name?: string | null };
  /** Record `actor` in the actors table (default true). The HTTP server's base handle in token mode skips this. */
  register?: boolean;
}

function toActor(a: OpenOptions["actor"]): Actor {
  return { id: normalizeActorId(a.id), kind: a.kind ?? "human", display_name: a.display_name ?? null };
}

type S = Services;

/**
 * The single entry point used by every interface (MCP, HTTP, admin CLI, tests). It opens the
 * database, binds a scope to the actor making the calls (`as`, `actingAs` and `authenticate` return
 * a new instance for another actor on the same database) and exposes that scope's entity services
 * as `services`, built by the composition root (container.ts), where the behaviour lives.
 *
 * The adapters (MCP tools, resources and prompts, HTTP routes, the admin CLI) call
 * `svc.services.<entity>.<method>()` directly. The delegating methods below are a convenience kept
 * for the tests and for external callers of tasker-core; a new service method doesn't need one.
 */
export class TaskerService {
  /** The per-entity services for this scope; adapters call these directly. */
  readonly services: Services;

  private constructor(
    private readonly root: Root,
    private readonly scope: ActorScope,
  ) {
    this.services = createServices(root, scope);
  }

  get db(): Db {
    return this.root.db;
  }
  get location(): string {
    return this.root.location;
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

  static async open(opts: OpenOptions): Promise<TaskerService> {
    const config = resolveDatabaseUrl(opts.databaseUrl);
    const db = await createDatabase(config);
    await migrateToLatest(db);
    const root: Root = { db, location: describeDatabase(config), clock: systemClock, ids: defaultIdGenerator };
    const svc = new TaskerService(root, new ActorScope(toActor(opts.actor)));
    if (opts.register !== false) await svc.services.actors.registerSelf();
    return svc;
  }

  /** Same database, different acting identity (e.g. per HTTP request). */
  async as(actor: OpenOptions["actor"]): Promise<TaskerService> {
    const svc = new TaskerService(this.root, new ActorScope(toActor(actor)));
    await svc.services.actors.registerSelf();
    return svc;
  }

  /**
   * Act as a registered agent persona (e.g. "reviewer") for subsequent calls, while recording this
   * service's identity as `via`. Only agents can be impersonated: never humans, so an agent can't
   * post as the user. Passing undefined, or this service's own id, returns this service unchanged.
   */
  async actingAs(personaId: string | undefined | null): Promise<TaskerService> {
    const persona = await this.services.actors.resolvePersona(personaId);
    if (!persona) return this;
    return new TaskerService(this.root, new ActorScope(persona, this.scope.via ?? this.scope.actor.id));
  }

  /** Resolve a bearer token to a service acting as its actor, or null if unknown/revoked. */
  async authenticate(secret: string): Promise<TaskerService | null> {
    const actor = await this.services.tokens.authenticate(secret);
    return actor ? new TaskerService(this.root, new ActorScope(actor)) : null;
  }

  async close(): Promise<void> {
    await this.root.db.destroy();
  }

  // Actors and tokens
  registerAgent: S["actors"]["registerAgent"] = (input) => this.services.actors.registerAgent(input);
  listActors: S["actors"]["listActors"] = () => this.services.actors.listActors();
  createToken: S["tokens"]["createToken"] = (input) => this.services.tokens.createToken(input);
  listTokens: S["tokens"]["listTokens"] = (opts) => this.services.tokens.listTokens(opts);
  revokeTokens: S["tokens"]["revokeTokens"] = (target) => this.services.tokens.revokeTokens(target);
  countTokens: S["tokens"]["countTokens"] = () => this.services.tokens.countTokens();

  // Playbooks
  getPlaybook: S["playbooks"]["getPlaybook"] = (name, space) => this.services.playbooks.getPlaybook(name, space);
  listPlaybooks: S["playbooks"]["listPlaybooks"] = () => this.services.playbooks.listPlaybooks();
  setPlaybook: S["playbooks"]["setPlaybook"] = (input) => this.services.playbooks.setPlaybook(input);
  resetPlaybook: S["playbooks"]["resetPlaybook"] = (input) => this.services.playbooks.resetPlaybook(input);

  // Overview, spaces, statuses, lists
  getOverview: S["overview"]["getOverview"] = () => this.services.overview.getOverview();
  listSpaces: S["spaces"]["listSpaces"] = (opts) => this.services.spaces.listSpaces(opts);
  getSpace: S["spaces"]["getSpace"] = (ref) => this.services.spaces.getSpace(ref);
  createSpace: S["spaces"]["createSpace"] = (input) => this.services.spaces.createSpace(input);
  updateSpace: S["spaces"]["updateSpace"] = (input) => this.services.spaces.updateSpace(input);
  createStatus: S["statuses"]["createStatus"] = (input) => this.services.statuses.createStatus(input);
  updateStatus: S["statuses"]["updateStatus"] = (input) => this.services.statuses.updateStatus(input);
  reorderStatuses: S["statuses"]["reorderStatuses"] = (input) => this.services.statuses.reorderStatuses(input);
  deleteStatus: S["statuses"]["deleteStatus"] = (input) => this.services.statuses.deleteStatus(input);
  createList: S["lists"]["createList"] = (input) => this.services.lists.createList(input);

  // Tasks
  queryTasks: S["tasks"]["queryTasks"] = (input) => this.services.tasks.queryTasks(input);
  getTask: S["tasks"]["getTask"] = (input) => this.services.tasks.getTask(input);
  createTasks: S["taskWrites"]["createTasks"] = (input) => this.services.taskWrites.createTasks(input);
  updateTask: S["taskWrites"]["updateTask"] = (input) => this.services.taskWrites.updateTask(input);
  claimTask: S["claims"]["claimTask"] = (input) => this.services.claims.claimTask(input);
  releaseTask: S["claims"]["releaseTask"] = (input) => this.services.claims.releaseTask(input);
  addComment: S["comments"]["addComment"] = (input) => this.services.comments.addComment(input);
  setDependency: S["dependencies"]["setDependency"] = (input) => this.services.dependencies.setDependency(input);
  editChecklist: S["checklists"]["editChecklist"] = (input) => this.services.checklists.editChecklist(input);
  getActivity: S["activity"]["getActivity"] = (input) => this.services.activity.getActivity(input);

  // Custom fields and saved views
  listFields: S["fields"]["listFields"] = (input) => this.services.fields.listFields(input);
  createField: S["fields"]["createField"] = (input) => this.services.fields.createField(input);
  updateField: S["fields"]["updateField"] = (input) => this.services.fields.updateField(input);
  listViews: S["views"]["listViews"] = (input) => this.services.views.listViews(input);
  createView: S["views"]["createView"] = (input) => this.services.views.createView(input);
  updateView: S["views"]["updateView"] = (input) => this.services.views.updateView(input);
  deleteView: S["views"]["deleteView"] = (input) => this.services.views.deleteView(input);
  queryView: S["views"]["queryView"] = (input) => this.services.views.queryView(input);
}
