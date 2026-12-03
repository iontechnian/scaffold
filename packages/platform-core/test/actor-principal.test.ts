// TASKER-46 (decisions.md D48 (5)): an actor's principal follows agents' owners to the end.
import { describe, expect, it } from "vitest";
import { MAX_OWNER_DEPTH, principal, type PrincipalRow } from "../src/index.js";

const rows = (entries: Record<string, PrincipalRow>) => (id: string) => entries[id];
const agent = (owner_id: string | null): PrincipalRow => ({ kind: "agent", owner_id });
const human: PrincipalRow = { kind: "human", owner_id: null };

describe("principal", () => {
  it("is the actor itself for a human, an unknown id and an agent without an owner", async () => {
    const lookup = rows({ bob: human, bot: agent(null) });
    expect(await principal("bob", lookup)).toBe("bob");
    expect(await principal("ghost", lookup)).toBe("ghost");
    expect(await principal("bot", lookup)).toBe("bot");
  });

  it("follows owners through agents to the human at the end", async () => {
    const lookup = rows({ bob: human, "bob-claude": agent("bob"), "bob-old": agent("bob-claude"), "bob-older": agent("bob-old") });
    expect(await principal("bob-claude", lookup)).toBe("bob");
    expect(await principal("bob-old", lookup)).toBe("bob");
    expect(await principal("bob-older", lookup)).toBe("bob");
  });

  it("stops at a human even if its row records an owner, and at a shared persona", async () => {
    expect(await principal("x", rows({ x: agent("bob"), bob: { kind: "human", owner_id: "eve" } }))).toBe("bob");
    const lookup = rows({ p: agent("reviewer"), reviewer: agent("mallory"), mallory: human });
    expect(await principal("reviewer", lookup, new Set(["reviewer"]))).toBe("reviewer");
    expect(await principal("p", lookup, new Set(["reviewer"]))).toBe("reviewer");
  });

  it("makes an actor in a cycle or a too long chain its own principal", async () => {
    expect(await principal("a", rows({ a: agent("b"), b: agent("a") }))).toBe("a");
    const chain: Record<string, PrincipalRow> = { [`a${MAX_OWNER_DEPTH + 1}`]: human };
    for (let i = 0; i <= MAX_OWNER_DEPTH; i++) chain[`a${i}`] = agent(`a${i + 1}`);
    expect(await principal("a0", rows(chain))).toBe("a0");
    expect(await principal("a2", rows(chain))).toBe(`a${MAX_OWNER_DEPTH + 1}`);
  });

  it("accepts an async lookup", async () => {
    expect(await principal("bob-claude", async (id) => (id === "bob-claude" ? agent("bob") : human))).toBe("bob");
  });
});
