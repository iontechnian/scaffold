// SCAFF-3: a milestone's due date is a calendar day, shown as that day in any timezone.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import { milestoneDue } from "../src/milestone-due";

const DUE = "2026-12-20T00:00:00.000Z";

describe("milestoneDue west of UTC", () => {
  it("runs in a negative-offset timezone", () => {
    expect(new Date(2026, 11, 20).getTimezoneOffset()).toBeGreaterThan(0);
  });

  it("shows the stored day, not the day before", () => {
    const now = new Date(2026, 11, 1, 12);
    const due = milestoneDue(DUE, now);
    expect(due.label).toBe(new Date(2026, 11, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(due.label).toMatch(/20/);
    expect(due.title).toBe(new Date(2026, 11, 20).toLocaleDateString());
    expect(due.overdue).toBe(false);
  });

  it("is due tomorrow on the evening of the 19th, though it's already the 20th in UTC", () => {
    const now = new Date(2026, 11, 19, 23, 30);
    expect(now.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(milestoneDue(DUE, now)).toMatchObject({ label: "Tomorrow", overdue: false });
  });

  it("is due today all of the 20th, and overdue from the 21st", () => {
    expect(milestoneDue(DUE, new Date(2026, 11, 20, 0, 5))).toMatchObject({ label: "Today", overdue: false });
    expect(milestoneDue(DUE, new Date(2026, 11, 20, 23, 55))).toMatchObject({ label: "Today", overdue: false });
    expect(milestoneDue(DUE, new Date(2026, 11, 21, 0, 5))).toMatchObject({ label: "Yesterday", overdue: true });
  });
});
