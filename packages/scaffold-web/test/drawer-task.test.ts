import { describe, expect, it } from "vitest";
import { currentAlias, drawerTaskRef, resolvedAlias } from "../src/hooks/useDrawerTask";

describe("drawerTaskRef", () => {
  const alias = { opened: "tsk_abc123", ref: "WEB-12" };

  it("is the route's task when nothing was resolved", () => {
    expect(drawerTaskRef("WEB-3", null)).toBe("WEB-3");
    expect(drawerTaskRef(undefined, null)).toBeUndefined();
  });

  it("keeps the id the drawer was opened with while the route shows its ref", () => {
    expect(drawerTaskRef("WEB-12", alias)).toBe("tsk_abc123");
  });

  it("follows the route to any other task", () => {
    expect(drawerTaskRef("WEB-3", alias)).toBe("WEB-3");
    expect(drawerTaskRef(undefined, alias)).toBeUndefined();
  });
});

describe("currentAlias", () => {
  const alias = { opened: "tsk_abc123", ref: "WEB-12" };

  it("is kept while the route shows the task in either form", () => {
    expect(currentAlias("WEB-12", alias)).toBe(alias);
    expect(currentAlias("tsk_abc123", alias)).toBe(alias);
  });

  it("is cleared once the route leaves the task, so reopening it by its ref fetches by the ref", () => {
    expect(currentAlias(undefined, alias)).toBeNull();
    expect(currentAlias("WEB-3", alias)).toBeNull();
    expect(drawerTaskRef("WEB-12", currentAlias(undefined, alias))).toBe("WEB-12");
  });
});

describe("resolvedAlias", () => {
  it("records the id the drawer was opened with against the loaded ref", () => {
    expect(resolvedAlias("tsk_abc123", "tsk_abc123", "WEB-12")).toEqual({ opened: "tsk_abc123", ref: "WEB-12" });
  });

  it("does nothing when the route already shows the ref, so the drawer isn't refetched", () => {
    expect(resolvedAlias("tsk_abc123", "WEB-12", "WEB-12")).toBeNull();
    expect(resolvedAlias("WEB-12", "WEB-12", "WEB-12")).toBeNull();
  });

  it("does nothing without an open drawer", () => {
    expect(resolvedAlias(undefined, undefined, "WEB-12")).toBeNull();
  });
});
