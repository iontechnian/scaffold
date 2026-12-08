// Story fixtures: a space with the default statuses, lists, a folder and custom fields.
import type { FieldDTO, FolderDTO, ListDTO, SpaceDTO, StatusDTO } from "../../api";

export function status(patch: Partial<StatusDTO> & Pick<StatusDTO, "name" | "category">): StatusDTO {
  return { id: `sts_${patch.name.toLowerCase().replace(/\s+/g, "_")}`, color: null, position: 0, description: null, ...patch };
}

export const statuses: StatusDTO[] = [
  status({ name: "Backlog", category: "backlog", color: "#9ca3af", position: 0 }),
  status({ name: "To Do", category: "todo", color: "#64748b", position: 1 }),
  status({ name: "In Progress", category: "in_progress", color: "#3b82f6", position: 2 }),
  status({ name: "In Review", category: "review", color: "#a855f7", position: 3 }),
  status({ name: "Done", category: "done", color: "#22c55e", position: 4 }),
  status({ name: "Cancelled", category: "cancelled", color: "#ef4444", position: 5 }),
];

export function list(patch: Partial<ListDTO> & Pick<ListDTO, "name">): ListDTO {
  return { id: `lst_${patch.name.toLowerCase().replace(/\s+/g, "_")}`, space: "WEB", description: null, milestone: false, due_at: null, open_tasks: 0, ...patch };
}

export function folder(patch: Partial<FolderDTO> & Pick<FolderDTO, "name">): FolderDTO {
  return { id: `fol_${patch.name.toLowerCase().replace(/\s+/g, "_")}`, space: "WEB", description: null, position: 0, lists: [], ...patch };
}

export function field(patch: Partial<FieldDTO> & Pick<FieldDTO, "name" | "type">): FieldDTO {
  return { id: `fld_${patch.name.toLowerCase()}`, space: "WEB", options: null, description: null, position: 0, archived: false, ...patch };
}

export const releaseFolder = folder({
  name: "Release 1",
  lists: [list({ name: "Beta", milestone: true, due_at: "2026-12-20T00:00:00.000Z", progress: { done: 3, total: 8 }, folder: { id: "fol_release_1", name: "Release 1" } })],
});

export function space(patch: Partial<SpaceDTO> = {}): SpaceDTO {
  return {
    id: "spc_web",
    key: "WEB",
    name: "Website",
    description: "The marketing site and the signed-in app.",
    statuses,
    lists: [list({ name: "Frontend", open_tasks: 4 }), list({ name: "Backend", open_tasks: 2 })],
    folders: [releaseFolder],
    fields: [field({ name: "Effort", type: "number", position: 0 }), field({ name: "Area", type: "select", options: ["UI", "API", "Infra"], position: 1 })],
    ...patch,
  };
}
