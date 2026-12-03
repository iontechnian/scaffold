import { describe, expect, it } from "vitest";
import { collectionKey, keyFromName } from "../src/components/docs/collection-key";

describe("collection keys in the new-collection dialog", () => {
  it("makes a key from the name", () => {
    expect(keyFromName("Architecture notes")).toBe("architecture-notes");
    expect(keyFromName("Café menu")).toBe("cafe-menu");
    expect(keyFromName("2024 Plans")).toBe("plans");
    expect(keyFromName("A very long collection name indeed")).toBe("a-very-long-collecti");
    expect(keyFromName("Twenty characters x-y")).toBe("twenty-characters-x");
  });

  it("makes none the server would reject", () => {
    for (const name of ["A", "X!", "日本語", "42", "", "  "]) expect(keyFromName(name), name).toBeNull();
  });

  it("uses a typed key as given (any case) when it fits the rule, and says what to fix otherwise", () => {
    expect(collectionKey("Arch", "Whatever")).toEqual({ key: "arch" });
    expect(collectionKey(undefined, "Architecture")).toEqual({ key: "architecture" });
    expect(collectionKey("", "日本語")).toMatchObject({ error: expect.stringContaining("type one") });
    expect(collectionKey("a", "Architecture")).toMatchObject({ error: expect.stringContaining("can't be a key") });
    expect(collectionKey("my key", "Architecture")).toMatchObject({ error: expect.stringContaining("2 to 20") });
  });
});
