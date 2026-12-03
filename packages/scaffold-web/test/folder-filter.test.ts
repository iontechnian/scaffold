import { describe, expect, it } from "vitest";
import type { Overview, SpaceDTO, ViewDTO } from "../src/api";
import { defaultFilters, fromView, hasFilters, readFilters, routeForView, sameFilters, toViewFilters, writeFilters } from "../src/filters";
import { activeFolder, findFolder, folderSpace } from "../src/folder-filter";

const list = (id: string, name: string) => ({ id, name }) as never;
const web = {
  id: "spc_web",
  key: "WEB",
  name: "Website",
  statuses: [],
  lists: [list("lst_gen", "General")],
  folders: [{ id: "fld_rel", space: "WEB", name: "Releases", description: null, position: 0, lists: [list("lst_v1", "v1.0")] }],
} as unknown as SpaceDTO;
const ops = { id: "spc_ops", key: "OPS", name: "Infra", statuses: [], lists: [list("lst_ops", "General")] } as unknown as SpaceDTO;
const overview = { spaces: [web, ops], actors: [] } as unknown as Overview;
const view = (space: string | null, filters: ViewDTO["filters"]) => ({ id: "view_1", name: "V", space, filters }) as ViewDTO;

describe("folder filter", () => {
  it("finds a folder by id, name or KEY/name, only in its own space", () => {
    expect(findFolder(web, "fld_rel")?.name).toBe("Releases");
    expect(findFolder(web, " releases ")?.id).toBe("fld_rel");
    expect(findFolder(web, "web/Releases")?.id).toBe("fld_rel");
    expect(findFolder(web, "OPS/Releases")).toBeUndefined();
    expect(findFolder(ops, "fld_rel")).toBeUndefined();
  });

  it("applies only on a space board without an open list", () => {
    expect(activeFolder(web, false, "fld_rel")?.id).toBe("fld_rel");
    expect(activeFolder(web, true, "fld_rel")).toBeUndefined();
    expect(activeFolder(ops, false, "fld_rel")).toBeUndefined();
  });

  it("round-trips through the URL hash", () => {
    const p = new URLSearchParams();
    writeFilters(p, { ...defaultFilters(), folder: "fld_rel" });
    expect(p.get("folder")).toBe("fld_rel");
    expect(readFilters(p).folder).toBe("fld_rel");
  });

  it("saves the folder by name: plain in a space view, KEY/name instance-wide; not with a list open", () => {
    const f = { ...defaultFilters(), folder: "fld_rel" };
    expect(toViewFilters(f, { view: "space", space: web, scopeSpace: "WEB" })).toMatchObject({ folder: "Releases" });
    expect(toViewFilters(f, { view: "space", space: web })).toMatchObject({ space: "WEB", folder: "WEB/Releases" });
    expect(toViewFilters(f, { view: "space", space: web, listName: "v1.0", scopeSpace: "WEB" }).folder).toBeUndefined();
    expect(toViewFilters(f, { view: "space", space: ops }).folder).toBeUndefined();
  });

  it("opens a saved view with a folder on its space board, with the folder selected", () => {
    const inSpace = routeForView(view("WEB", { folder: "releases" }), overview);
    expect(inSpace).toMatchObject({ view: "space", space: "WEB", filters: { folder: "fld_rel" } });
    const instance = routeForView(view(null, { folder: "WEB/Releases" }), overview);
    expect(instance).toMatchObject({ view: "space", space: "WEB", filters: { folder: "fld_rel" } });
    // The opened view isn't "modified" just because the UI keeps the id and the view the name.
    expect(sameFilters(inSpace.filters, fromView({ folder: "releases" }, web))).toBe(true);
  });

  it("opens an instance-wide view whose folder is a plain name or id on the folder's space", () => {
    expect(routeForView(view(null, { folder: "releases" }), overview)).toMatchObject({ view: "space", space: "WEB", filters: { folder: "fld_rel" } });
    expect(routeForView(view(null, { folder: "fld_rel" }), overview)).toMatchObject({ view: "space", space: "WEB", filters: { folder: "fld_rel" } });
    // A name two spaces share stays on the all board, as query_tasks then asks for a space.
    const ops2 = { ...ops, folders: [{ id: "fld_ops", space: "OPS", name: "Releases", description: null, position: 0, lists: [] }] } as unknown as SpaceDTO;
    const both = { spaces: [web, ops2], actors: [] } as unknown as Overview;
    expect(folderSpace(both, "Releases")).toBeUndefined();
    expect(routeForView(view(null, { folder: "OPS/Releases" }), both)).toMatchObject({ view: "space", space: "OPS", filters: { folder: "fld_ops" } });
    // A prefixed folder that's gone still opens its space.
    expect(folderSpace(overview, "WEB/Archived")?.key).toBe("WEB");
    expect(folderSpace(overview, "Nope")).toBeUndefined();
  });

  it("counts the folder as a filter only where it applies", () => {
    const f = { ...defaultFilters(), folder: "fld_rel" };
    expect(hasFilters(f, activeFolder(web, false, f.folder))).toBe(true);
    expect(hasFilters(f, activeFolder(web, true, f.folder))).toBe(false);
    expect(hasFilters(f, activeFolder(ops, false, f.folder))).toBe(false);
    expect(hasFilters({ ...f, folder: "Gone" }, activeFolder(web, false, "Gone"))).toBe(false);
  });
});
