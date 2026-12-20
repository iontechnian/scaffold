// RUN-21: scaffold becoming unreachable is logged once, and its coming back once, across the
// heartbeat and the poll loop; other errors are logged each time.
import { afterEach, describe, expect, it } from "vitest";
import type { Log } from "../src/log.js";
import { Reachability, causeOf, formatDuration } from "../src/scaffold/reachability.js";
import { ScaffoldApiError } from "../src/scaffold/scaffold-api.js";
import { BASE, harness, type Harness } from "./harness.js";

const recording = () => {
  const lines: string[] = [];
  const log: Log = { info: (l) => lines.push(`INFO ${l}`), error: (l) => lines.push(`ERROR ${l}`) };
  return { lines, log };
};

const refused = () => new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:4318"), { code: "ECONNREFUSED" }) });

describe("Reachability", () => {
  it("logs an outage once with its cause and its end once with how long it lasted", () => {
    const { lines, log } = recording();
    let t = 1_000;
    const r = new Reachability(log, "http://host:4318", () => t);
    r.reached();
    expect(r.failed(refused())).toBe(true);
    t += 30_000;
    expect(r.failed(refused())).toBe(true);
    t += 95_000;
    r.reached();
    r.reached();
    expect(lines).toEqual(["ERROR scaffold unreachable at http://host:4318 (ECONNREFUSED); retrying every poll", "INFO scaffold reachable again after 2m 05s"]);
  });

  it("leaves other errors to the caller", () => {
    const { lines, log } = recording();
    const r = new Reachability(log, BASE);
    expect(r.failed(new ScaffoldApiError(503, "HTTP_503", "down"))).toBe(false);
    expect(r.failed(new Error("boom"))).toBe(false);
    expect(r.down).toBe(false);
    expect(lines).toEqual([]);
  });

  it("reads the cause's code, else its message, else the error's", () => {
    expect(causeOf(refused())).toBe("ECONNREFUSED");
    expect(causeOf(new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND host") }))).toBe("getaddrinfo ENOTFOUND host");
    expect(causeOf(new TypeError("fetch failed"))).toBe("fetch failed");
  });

  it("formats durations", () => {
    expect([formatDuration(400), formatDuration(45_000), formatDuration(185_000), formatDuration(3_725_000)]).toEqual(["0s", "45s", "3m 05s", "1h 02m"]);
  });
});

describe("the runner while scaffold is unreachable", () => {
  let h: Harness;
  afterEach(() => h?.close());

  it("logs one unreachable line across failed heartbeats and polls, and one when a call goes through again", async () => {
    h = await harness();
    const { lines, log } = recording();
    h.deps.log = log;
    let t = 0;
    const runner = h.restart(() => t);
    h.net.down = true;
    for (let i = 0; i < 3; i++) {
      await runner.beat();
      expect(await runner.pollLogged()).toBe(false);
      t += 10_000;
    }
    expect(lines).toEqual([`ERROR scaffold unreachable at ${BASE} (ECONNREFUSED); retrying every poll`]);
    h.net.down = false;
    await runner.beat();
    await runner.pollLogged();
    await runner.idle();
    expect(lines.filter((l) => l.includes("scaffold "))).toEqual([`ERROR scaffold unreachable at ${BASE} (ECONNREFUSED); retrying every poll`, "INFO scaffold reachable again after 30s"]);
    expect(lines.filter((l) => l.startsWith("ERROR"))).toHaveLength(1);
  });

  it("still logs every other error each time", async () => {
    h = await harness();
    const { lines, log } = recording();
    h.deps.log = log;
    const runner = h.restart();
    const api = h.deps.api;
    h.deps.api = Object.assign(Object.create(Object.getPrototypeOf(api)), api, {
      heartbeat: async () => {
        throw new ScaffoldApiError(404, "NOT_FOUND", "runner sandbox-1 isn't registered");
      },
      openRuns: async () => {
        throw new ScaffoldApiError(503, "HTTP_503", "Service Unavailable");
      },
    });
    for (let i = 0; i < 2; i++) {
      await runner.beat();
      await runner.pollLogged();
    }
    h.deps.api = api;
    expect(lines).toEqual([
      "ERROR heartbeat failed: runner sandbox-1 isn't registered",
      "ERROR poll failed: Service Unavailable",
      "ERROR heartbeat failed: runner sandbox-1 isn't registered",
      "ERROR poll failed: Service Unavailable",
    ]);
  });
});
