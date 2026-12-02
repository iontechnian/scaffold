import { describe, expect, it } from "vitest";
import { drawerTaskRef } from "../src/hooks/useDrawerTask";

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
