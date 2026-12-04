// SCAFF-3: the date field saves only a complete date, not each step of typing a year.
import { describe, expect, it } from "vitest";
import { isCompleteDay } from "../src/date-input";

describe("isCompleteDay", () => {
  it("accepts a full date", () => {
    expect(isCompleteDay("2026-12-20")).toBe(true);
    expect(isCompleteDay("1000-01-01")).toBe(true);
  });

  it("refuses the partial years a date input reports while typing", () => {
    for (const day of ["0002-12-20", "0020-12-20", "0202-12-20"]) expect(isCompleteDay(day)).toBe(false);
  });

  it("refuses empty, malformed and impossible dates", () => {
    for (const day of ["", "2026-12", "20261220", "2026-02-30", "2026-13-01"]) expect(isCompleteDay(day)).toBe(false);
  });
});
