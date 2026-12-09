// GH-7 (docs/suite/github.md §6): the poller's interval setting and loop, with a stand-in sync service
// (the passes themselves are tested in github-core's sync.test.ts).
import type { SyncOptions, SyncReportDTO } from "@scaffold/github-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { githubSyncInterval, startGitHubPoller } from "../src/github-poller.js";
import { SyncPasses } from "../src/github-sync-passes.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("githubSyncInterval", () => {
  it("reads SCAFFOLD_GITHUB_SYNC_INTERVAL in seconds, 120 by default, 0 for off, and refuses anything else", () => {
    expect(githubSyncInterval({})).toBe(120);
    expect(githubSyncInterval({ SCAFFOLD_GITHUB_SYNC_INTERVAL: "30" })).toBe(30);
    expect(githubSyncInterval({ SCAFFOLD_GITHUB_SYNC_INTERVAL: "0" })).toBe(0);
    expect(githubSyncInterval({ SCAFFOLD_GITHUB_SYNC_INTERVAL: "86400" })).toBe(86400);
    for (const bad of ["-5", "2m", "1.5", "86401", "3000000"]) expect(() => githubSyncInterval({ SCAFFOLD_GITHUB_SYNC_INTERVAL: bad })).toThrow(/SCAFFOLD_GITHUB_SYNC_INTERVAL/);
  });
});

function stub(report: SyncReportDTO = { skipped: null, repos: [] }, blockSecond = false, failAutomation = 0) {
  const passes: SyncOptions[] = [];
  /** GH-8: the PR automation's runs, each after a pass, by the persona the poller's handle switched to. */
  const automation: string[] = [];
  let release: (() => void) | null = null;
  const svc = {
    actingAs: async (persona: string) => ({ ...svc, services: { ...svc.services, persona } }),
    services: {
      persona: "server",
      prAutomation: {
        run: async (services: { persona: string }) => {
          if (failAutomation-- > 0) throw new Error("settings unreadable");
          automation.push(`${services.persona} after pass ${passes.length}`);
          return { handled: 0, moved: [], comments: 0, refused: [], pending: [] };
        },
      },
      pullRequestSync: {
        syncAll: async (options: SyncOptions = {}) => {
          passes.push(options);
          if (blockSecond && passes.length === 2) await new Promise<void>((r) => (release = r));
          return report;
        },
      },
    },
  };
  return { svc: svc as never, passes, automation, release: () => release?.() };
}

const quiet = () => ({ log: vi.fn(), warn: vi.fn() });

describe("startGitHubPoller", () => {
  it("syncs at once, then every interval, and stop aborts the running pass and waits for it", async () => {
    vi.useFakeTimers();
    const s = stub(undefined, true);
    const poller = startGitHubPoller(s.svc, 120, quiet());
    await vi.advanceTimersByTimeAsync(0);
    expect(s.passes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(s.passes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.passes).toHaveLength(2);
    // The second pass is running: stop aborts it and waits.
    let stopped = false;
    const stopping = poller.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(s.passes[1]!.signal!.aborted).toBe(true);
    // Each pass skips repos synced within half the interval, so a second replica doesn't redo them.
    expect(s.passes[0]!.freshMs).toBe(60_000);
    expect(stopped).toBe(false);
    s.release();
    await stopping;
    await vi.advanceTimersByTimeAsync(1_000_000);
    expect(s.passes).toHaveLength(2);
  });

  it("runs the PR automation after each pass, as github on the poller's handle (GH-8)", async () => {
    vi.useFakeTimers();
    const s = stub();
    const poller = startGitHubPoller(s.svc, 10, quiet());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.automation).toEqual(["github after pass 1", "github after pass 2"]);
    await poller.stop();
  });

  it("logs a failing PR automation once until it changes or succeeds", async () => {
    vi.useFakeTimers();
    const log = quiet();
    const s = stub(undefined, false, 3);
    const poller = startGitHubPoller(s.svc, 1, log);
    await vi.advanceTimersByTimeAsync(4_500);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("settings unreadable"));
    expect(s.automation.length).toBeGreaterThan(0);
    await poller.stop();
  });

  it("never syncs with an interval of 0", async () => {
    vi.useFakeTimers();
    const s = stub();
    const poller = startGitHubPoller(s.svc, 0, quiet());
    await vi.advanceTimersByTimeAsync(1_000_000);
    expect(s.passes).toHaveLength(0);
    await poller.stop();
  });

  it("logs why nothing was synced once, and each failed repo", async () => {
    vi.useFakeTimers();
    const log = quiet();
    const s = stub({ skipped: { message: "GitHub isn't connected.", hint: null }, repos: [] });
    const poller = startGitHubPoller(s.svc, 1, log);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(log.log).toHaveBeenCalledTimes(1);
    expect(log.log.mock.calls[0]![0]).toContain("isn't connected");
    await poller.stop();

    const failing = stub({ skipped: null, repos: [{ repo: "acme/web", spaces: ["WEB"], outcome: "failed", pull_requests: 0, changed: 0, error: "no access", rate_limited_until: null, last_synced_at: null }] });
    const warnLog = quiet();
    const p2 = startGitHubPoller(failing.svc, 120, warnLog);
    await vi.advanceTimersByTimeAsync(0);
    expect(warnLog.warn).toHaveBeenCalledWith("GitHub sync: acme/web failed: no access");
    // The same problem on later passes isn't logged again.
    await vi.advanceTimersByTimeAsync(360_000);
    expect(failing.passes.length).toBeGreaterThan(2);
    expect(warnLog.warn).toHaveBeenCalledTimes(1);
    await p2.stop();
  });
});

describe("SyncPasses", () => {
  it("stop aborts the running sync-now passes and waits for them to end", async () => {
    const passes = new SyncPasses();
    let ended = false;
    const run = passes.run(
      (signal) =>
        new Promise<string>((resolve) =>
          signal.addEventListener("abort", () =>
            setTimeout(() => {
              ended = true;
              resolve("stopped");
            }, 10),
          ),
        ),
    );
    const failing = passes.run(async () => {
      throw new Error("boom");
    });
    await expect(failing).rejects.toThrow("boom");
    await passes.stop();
    expect(ended).toBe(true);
    expect(await run).toBe("stopped");
  });
});
