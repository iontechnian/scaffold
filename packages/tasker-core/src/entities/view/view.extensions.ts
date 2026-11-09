import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { TaskQueryExtension } from "../task/task-extensions.js";
import type { QueryTasksInput } from "../task/task.shapes.js";
import { storedViewFilters } from "./view.mapper.js";
import type { ViewRepository } from "./view.repository.js";

/** query_tasks with `view`: the view's filters, overridden by any argument the caller passed. */
export class ViewQueryFilters implements TaskQueryExtension {
  constructor(
    private readonly db: Db,
    private readonly views: ViewRepository,
    private readonly spaces: SpaceRepository,
  ) {}

  async prepare(input: QueryTasksInput): Promise<QueryTasksInput> {
    if (!input.view) return input;
    const { view, ...explicit } = input;
    const row = await this.views.resolve(this.db, view);
    const base: QueryTasksInput = storedViewFilters(row.filters);
    // A space view without its own space filter is about that space.
    if (!base.space && row.scope !== INSTANCE_SCOPE) base.space = (await this.spaces.byId(this.db, row.scope)).key;
    const overrides = Object.fromEntries(Object.entries(explicit).filter(([, v]) => v !== undefined));
    return { ...base, ...overrides };
  }
}
