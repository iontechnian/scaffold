import { describe, expect, it } from "vitest";
import { envName, readEnv } from "../src/shared/env.js";

describe("readEnv", () => {
  it("reads SCAFFOLD_ and ignores the old TASKER_ names (PLAT-21)", () => {
    expect(readEnv("PORT", { SCAFFOLD_PORT: "5000" })).toBe("5000");
    expect(readEnv("PORT", { TASKER_PORT: "4000" })).toBeUndefined();
    expect(readEnv("PORT", { SCAFFOLD_PORT: "5000", TASKER_PORT: "4000" })).toBe("5000");
    expect(readEnv("HOST", {})).toBeUndefined();
  });

  it("treats an empty SCAFFOLD_ value as set, like the ?? reads it replaced", () => {
    expect(readEnv("HOST", { SCAFFOLD_HOST: "", SCAFFOLD_DEFAULT_HOST: "0.0.0.0" })).toBe("");
  });

  it("reads SCAFFOLD_DEFAULT_ last, so a user-set value beats an image default", () => {
    const image = { SCAFFOLD_DEFAULT_PORT: "4317" };
    expect(readEnv("PORT", image)).toBe("4317");
    expect(readEnv("PORT", { ...image, TASKER_PORT: "4000" })).toBe("4317");
    expect(readEnv("PORT", { ...image, SCAFFOLD_PORT: "5000" })).toBe("5000");
  });
});

describe("envName", () => {
  it("names the variable the value actually came from", () => {
    expect(envName("PORT", { TASKER_PORT: "x" })).toBe("SCAFFOLD_PORT");
    expect(envName("PORT", { SCAFFOLD_DEFAULT_PORT: "x" })).toBe("SCAFFOLD_DEFAULT_PORT");
    expect(envName("PORT", { SCAFFOLD_PORT: "x", SCAFFOLD_DEFAULT_PORT: "y" })).toBe("SCAFFOLD_PORT");
    expect(envName("PORT", {})).toBe("SCAFFOLD_PORT");
  });
});
