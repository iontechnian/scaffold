// SCAFF-3, SCAFF-11: a due date (a milestone's or a task's) is a calendar day, shown as that day in any timezone.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import { dueDay } from "../src/due-day";

const DUE = "2026-12-20T00:00:00.000Z";

describe("dueDay west of UTC", () => {
  it("runs in a negative-offset timezone", () => {
    expect(new Date(2026, 11, 20).getTimezoneOffset()).toBeGreaterThan(0);
  });

  it("shows the stored day, not the day before", () => {
    const now = new Date(2026, 11, 1, 12);
    const due = dueDay(DUE, now);
    expect(due.label).toBe(new Date(2026, 11, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(due.label).toMatch(/20/);
    expect(due.title).toBe(new Date(2026, 11, 20).toLocaleDateString());
    expect(due.overdue).toBe(false);
  });

  it("is due tomorrow on the evening of the 19th, though it's already the 20th in UTC", () => {
    const now = new Date(2026, 11, 19, 23, 30);
    expect(now.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(dueDay(DUE, now)).toMatchObject({ label: "Tomorrow", overdue: false });
  });

  it("is due today all of the 20th, and overdue from the 21st", () => {
    expect(dueDay(DUE, new Date(2026, 11, 20, 0, 5))).toMatchObject({ label: "Today", overdue: false });
    expect(dueDay(DUE, new Date(2026, 11, 20, 23, 55))).toMatchObject({ label: "Today", overdue: false });
    expect(dueDay(DUE, new Date(2026, 11, 21, 0, 5))).toMatchObject({ label: "Yesterday", overdue: true });
  });

  it("is not overdue on the day itself, a regression the old instant reading had in New York", () => {
    // Read as an instant, midnight UTC on the 20th is 19:00 on the 19th here, so the 20th looked a day late.
    expect(new Date(DUE).getDate()).toBe(19);
    expect(dueDay(DUE, new Date(2026, 11, 20, 9)).overdue).toBe(false);
  });

  it("reads a due date with a time as the day its date part names, as the drawer's date field does", () => {
    expect(dueDay("2026-12-20T17:00:00.000Z", new Date(2026, 11, 20, 9))).toMatchObject({ label: "Today", overdue: false });
  });

  it("labels later and earlier days with the date", () => {
    expect(dueDay(DUE, new Date(2026, 11, 25)).label).toBe(new Date(2026, 11, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(dueDay(DUE, new Date(2026, 11, 25)).overdue).toBe(true);
  });
});
