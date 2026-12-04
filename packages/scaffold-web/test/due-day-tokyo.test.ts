// SCAFF-11: due dates east of UTC. A date-only due date is the stored day; a timed one is read in local time.
process.env.TZ = "Asia/Tokyo";

import { describe, expect, it } from "vitest";
import { dueDay } from "../src/due-day";

describe("dueDay east of UTC", () => {
  it("runs in a positive-offset timezone", () => {
    expect(new Date(2026, 11, 20).getTimezoneOffset()).toBeLessThan(0);
  });

  it("shows a date-only due date as the stored day", () => {
    const due = dueDay("2026-12-20T00:00:00.000Z", new Date(2026, 11, 20, 1));
    expect(due).toMatchObject({ label: "Today", overdue: false });
    expect(due.title).toBe(new Date(2026, 11, 20).toLocaleDateString());
    expect(dueDay("2026-12-20T00:00:00.000Z", new Date(2026, 11, 21, 8)).overdue).toBe(true);
  });

  it("reads a due date with a time as an instant in local time, not by its UTC date", () => {
    // 20:00 UTC on the 20th is 05:00 on the 21st in Tokyo: due on the 21st here.
    const timed = "2026-12-20T20:00:00.000Z";
    expect(dueDay(timed, new Date(2026, 11, 21, 9))).toMatchObject({ label: "Today", overdue: false });
    expect(dueDay(timed, new Date(2026, 11, 20, 9))).toMatchObject({ label: "Tomorrow", overdue: false });
    expect(dueDay(timed, new Date(2026, 11, 1)).title).toBe(new Date(2026, 11, 21).toLocaleDateString());
  });
});
