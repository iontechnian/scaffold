import { sql } from "kysely";
import { type Clock, invalid, type IdGenerator, type ActivityLogger, normalizeActorId, type ActorScope } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import type { FolderRepository } from "../folder/folder.repository.js";
import type { ListRepository } from "../list/list.repository.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import type { TaskQueryService } from "../task/task-query.service.js";
import type { TaskSummary } from "../task/task.dto.js";
import type { ViewDTO } from "./view.dto.js";
import { compactViewFilters, describeViewFilters, storedViewFilters, viewDto, viewName } from "./view.mapper.js";
import type { ViewRepository } from "./view.repository.js";
import { viewFilters, type CreateViewInput, type DeleteViewInput, type ListViewsInput, type QueryViewInput, type UpdateViewInput, type ViewFilters } from "./view.shapes.js";
import type { SavedViewsTable } from "./view.table.js";

/**
 * Saved views (TASKER-6): named, shared query_tasks filters. Anyone can edit them (no roles yet).
 * Filters are stored as given (names, not ids) so views survive renames where possible, and "me"
 * is resolved per viewer when the view runs.
 */
export class ViewService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly views: ViewRepository,
    private readonly spaces: SpaceRepository,
    private readonly lists: ListRepository,
    private readonly folders: FolderRepository,
    private readonly query: TaskQueryService,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Every view, or one space's views plus the instance-wide ones. Instance-wide first, then by space and position. */
  async listViews(input: ListViewsInput = {}): Promise<ViewDTO[]> {
    const sp = input.space ? await this.spaces.resolve(this.db, input.space) : null;
    let q = this.views.query(this.db);
    if (sp) q = q.where("v.scope", "in", [sp.id, INSTANCE_SCOPE]);
    const rows = await q
      .orderBy(sql`case when v.scope = ${INSTANCE_SCOPE} then 0 else 1 end`)
      .orderBy("s.key")
      .orderBy("v.position")
      .orderBy("v.name")
      .execute();
    return rows.map(viewDto);
  }

  async createView(input: CreateViewInput): Promise<ViewDTO> {
    const name = viewName(input.name);
    const id = await this.db.transaction().execute(async (trx) => {
      const sp = input.space ? await this.spaces.resolve(trx, input.space) : null;
      const scope = sp?.id ?? INSTANCE_SCOPE;
      const filters = await this.checkFilters(trx, input.filters, sp);
      await this.views.assertNameFree(trx, scope, name, sp);
      const max = await trx.selectFrom("saved_views").select((eb) => eb.fn.max("position").as("p")).where("scope", "=", scope).executeTakeFirst();
      const ts = this.clock.now();
      const id = this.ids.newId("view");
      await trx
        .insertInto("saved_views")
        .values({ id, name, scope, filters: JSON.stringify(filters), position: Number(max?.p ?? -1) + 1, created_by: this.scope.actor.id, created_at: ts, updated_at: ts })
        .execute();
      await this.activity.log(trx, {
        space_id: sp?.id,
        action: "view_created",
        summary: `${this.scope.who} saved view "${name}" ${sp ? `in ${sp.key}` : "for the whole instance"}: ${describeViewFilters(filters)}`,
        changes: { filters: [null, filters] },
      });
      return id;
    });
    return this.views.byId(this.db, id);
  }

  async updateView(input: UpdateViewInput): Promise<ViewDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const row = await this.views.resolve(trx, input.view);
      const sp = row.scope === INSTANCE_SCOPE ? null : await this.spaces.byId(trx, row.scope);
      const patch: Partial<SavedViewsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      const parts: string[] = [];
      if (input.name !== undefined) {
        const name = viewName(input.name);
        if (name !== row.name) {
          await this.views.assertNameFree(trx, row.scope, name, sp, row.id);
          patch.name = name;
          changes.name = [row.name, name];
          parts.push(`renamed to "${name}"`);
        }
      }
      if (input.filters !== undefined) {
        const before = storedViewFilters(row.filters);
        const filters = await this.checkFilters(trx, input.filters, sp);
        const json = JSON.stringify(filters);
        if (json !== JSON.stringify(before)) {
          patch.filters = json;
          changes.filters = [before, filters];
          parts.push(`filters now ${describeViewFilters(filters)}`);
        }
      }
      if (input.position !== undefined && input.position !== row.position) {
        patch.position = input.position;
        changes.position = [row.position, input.position];
        parts.push(`position ${row.position} → ${input.position}`);
      }
      if (parts.length) {
        await trx.updateTable("saved_views").set({ ...patch, updated_at: this.clock.now() }).where("id", "=", row.id).execute();
        await this.activity.log(trx, {
          space_id: sp?.id,
          action: "view_updated",
          summary: `${this.scope.who} updated view "${row.name}"${sp ? ` in ${sp.key}` : ""}: ${parts.join("; ")}`,
          changes,
        });
      }
      return row.id;
    });
    return this.views.byId(this.db, id);
  }

  async deleteView(input: DeleteViewInput): Promise<{ deleted: ViewDTO }> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.views.resolve(trx, input.view);
      const dto = await this.views.byId(trx, row.id);
      await trx.deleteFrom("saved_views").where("id", "=", row.id).execute();
      await this.activity.log(trx, {
        space_id: row.scope === INSTANCE_SCOPE ? undefined : row.scope,
        action: "view_deleted",
        summary: `${this.scope.who} deleted view "${dto.name}"${dto.space ? ` in ${dto.space}` : ""}`,
        changes: { filters: [dto.filters, null] },
      });
      return { deleted: dto };
    });
  }

  /** Run a saved view's filters through queryTasks as the calling actor ("me" = the caller). */
  async queryView(input: QueryViewInput): Promise<{ view: ViewDTO; tasks: TaskSummary[]; total: number; has_more: boolean }> {
    const row = await this.views.resolve(this.db, input.view);
    const view = await this.views.byId(this.db, row.id);
    return { view, ...(await this.query.queryTasks({ view: row.id, limit: input.limit, offset: input.offset })) };
  }

  /** Validate filters against the query_tasks shape and check that the space, folder and list they name exist. */
  private async checkFilters(db: Db, raw: unknown, sp: SpacesTable | null): Promise<ViewFilters> {
    const parsed = viewFilters.safeParse(raw ?? {});
    if (!parsed.success) {
      throw invalid(
        "Invalid view filters.",
        `Allowed filters: ${Object.keys(viewFilters.shape).join(", ")}; each takes the same values as query_tasks.`,
        parsed.error.issues,
      );
    }
    const filters = compactViewFilters(parsed.data);
    let space = sp;
    if (filters.space) {
      const fsp = await this.spaces.resolve(db, filters.space);
      if (sp && fsp.id !== sp.id) {
        throw invalid(`A view in ${sp.key} can't filter on space ${fsp.key}.`, `Drop the space filter, or save the view in ${fsp.key} or instance-wide.`);
      }
      space = fsp;
    }
    const folder = filters.folder ? await this.folders.resolve(db, space, filters.folder) : undefined;
    const list = filters.list ? await this.lists.resolve(db, space, filters.list) : undefined;
    // Both together only make sense when the list is in the folder; otherwise the view matches nothing.
    if (folder && list && list.folder_id !== folder.id) {
      const inFolder = await db.selectFrom("lists").select("name").where("folder_id", "=", folder.id).where("archived_at", "is", null).orderBy("name").execute();
      throw invalid(
        `List "${list.name}" isn't in folder "${folder.name}", so the view would match nothing.`,
        `Drop the folder filter (a list is already narrower), or pick a list in "${folder.name}"${inFolder.length ? `: ${inFolder.map((l) => l.name).join(", ")}` : ""}.`,
      );
    }
    if (filters.assignee && !["me", "none"].includes(filters.assignee.trim().toLowerCase())) normalizeActorId(filters.assignee);
    return filters;
  }
}
