import { describe, expect, it } from "vitest";
import { ScaffoldError, TaskerError, invalid, notFound } from "../src/index.js";

describe("ScaffoldError", () => {
  it("is the same class as the TaskerError alias", () => {
    const err = new TaskerError("CONFLICT", "Changed meanwhile.", "Read it again and retry.");
    expect(TaskerError).toBe(ScaffoldError);
    expect(err).toBeInstanceOf(ScaffoldError);
    expect(notFound("Task", "Call query_tasks.")).toBeInstanceOf(TaskerError);
  });

  it("serialises code, message, hint and details", () => {
    expect(invalid("Bad date.", "Use ISO-8601.", { field: "due_at" }).toJSON()).toEqual({
      error: "VALIDATION",
      message: "Bad date.",
      hint: "Use ISO-8601.",
      details: { field: "due_at" },
    });
  });
});
