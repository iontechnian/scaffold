import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview, SpaceDTO } from "../src/api";
import { defaultFilters } from "../src/filters";
import { LinkTargetSettler, retryDelay } from "../src/link-target-settler";
import type { Route } from "../src/route";

// SCAFF-15 (PR #81 review item 1): a describe in flight survives re-renders, and a failed one is asked again.
const ops = { id: "spc_ops", key: "OPS", name: "Infra", statuses: [], lists: [] } as unknown as SpaceDTO;
const overview = { spaces: [ops], actors: [] } as unknown as Overview;
const board = (r: Partial<Route>): Route => ({ view: "space", mode: "board", filters: defaultFilters(), ...r });
const described = (parent: string) => ({ "list://lst_gone": { uri: "list://lst_gone", scheme: "list", checked: true, exists: true, parent } }) as never;

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

function setup(start: Route) {
  let route = start;
  const replies: ReturnType<typeof deferred<Record<string, never>>>[] = [];
  const describe = vi.fn(() => {
    const d = deferred<Record<string, never>>();
    replies.push(d);
    return d.promise;
  });
  const replace = vi.fn((p: Partial<Route>) => (route = { ...route, ...p }));
  const settler = new LinkTargetSettler({ describe, current: () => route, replace });
  return { settler, describe, replace, replies, route: () => route, go: (r: Route) => (route = r) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("LinkTargetSettler", () => {
  it("settles a listed target at once, without asking the server", () => {
    const t = setup(board({ filters: { ...defaultFilters(), folder: "Releases" } }));
    const web = { id: "spc_web", key: "WEB", lists: [], folders: [{ id: "fol_rel", name: "Releases", lists: [] }] } as unknown as SpaceDTO;
    t.settler.update({ spaces: [web], actors: [] } as unknown as Overview);
    expect(t.describe).not.toHaveBeenCalled();
    expect(t.route()).toMatchObject({ space: "WEB", filters: { folder: "fol_rel" } });
  });

  it("applies a reply that arrives after the screen re-rendered, asking only once", async () => {
    const t = setup(board({ list: "lst_gone" }));
    t.settler.update(overview);
    t.settler.update(overview); // a live tick or StrictMode's second run while the reply is on its way
    t.settler.close();
    t.settler.open();
    t.settler.update(overview);
    expect(t.describe).toHaveBeenCalledTimes(1);
    t.replies[0]!.resolve(described("space://spc_ops"));
    await vi.runAllTimersAsync();
    expect(t.route()).toMatchObject({ space: "OPS", list: "lst_gone" });
  });

  it("doesn't move a route the user has left before the reply came", async () => {
    const t = setup(board({ list: "lst_gone" }));
    t.settler.update(overview);
    t.go(board({ space: "OPS" }));
    t.replies[0]!.resolve(described("space://spc_ops"));
    await vi.runAllTimersAsync();
    expect(t.replace).not.toHaveBeenCalled();
  });

  it("asks again after a failure, after a growing wait", async () => {
    const t = setup(board({ list: "lst_gone" }));
    t.settler.update(overview);
    t.replies[0]!.reject(new Error("offline"));
    await vi.advanceTimersByTimeAsync(retryDelay(1) - 1);
    expect(t.describe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.describe).toHaveBeenCalledTimes(2);
    t.replies[1]!.resolve(described("space://spc_ops"));
    await vi.runAllTimersAsync();
    expect(t.route()).toMatchObject({ space: "OPS" });
    expect([1, 2, 3, 10].map(retryDelay)).toEqual([2000, 4000, 8000, 30_000]);
  });

  it("asks again on the next change after a failure, and not at all once closed", async () => {
    const t = setup(board({ list: "lst_gone" }));
    t.settler.update(overview);
    t.replies[0]!.reject(new Error("offline"));
    await vi.advanceTimersByTimeAsync(0);
    t.settler.update(overview);
    expect(t.describe).toHaveBeenCalledTimes(2);
    t.settler.close();
    t.replies[1]!.reject(new Error("offline"));
    await vi.runAllTimersAsync();
    expect(t.describe).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask again about a link whose space isn't listed", async () => {
    const t = setup(board({ list: "lst_gone" }));
    t.settler.update(overview);
    t.replies[0]!.resolve(described("space://spc_hidden"));
    await vi.runAllTimersAsync();
    t.settler.update(overview);
    expect(t.describe).toHaveBeenCalledTimes(1);
    expect(t.replace).not.toHaveBeenCalled();
  });
});
