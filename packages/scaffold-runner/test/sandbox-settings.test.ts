// RUN-18 (decisions.md D83 (6), D76 (6)): a runner whose SCAFFOLD_RUNNER_SANDBOX names a stored
// sandbox definition takes its settings from the definition's runner_settings at each registration
// (a SCAFFOLD_RUNNER_* variable that is set still wins), clamps concurrency to the runner's 3, and
// reports the definition's version as sandbox_version. Real routes (test/harness.ts).
import { afterEach, describe, expect, it } from "vitest";
import { SANDBOX_SETTING_DEFAULTS } from "@scaffold/runner-core";
import { applySandboxSettings } from "../src/config/sandbox-settings.js";
import { readRunnerConfig } from "../src/config/runner-config.js";
import { ScaffoldApiError } from "../src/scaffold/scaffold-api.js";
import type { Log } from "../src/log.js";
import { harness, testConfig, type Harness } from "./harness.js";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const capture = () => {
  const lines: { level: "info" | "error"; line: string }[] = [];
  const log: Log = { info: (line) => lines.push({ level: "info", line }), error: (line) => lines.push({ level: "error", line }) };
  return { lines, log };
};

describe("readRunnerConfig: which sandbox settings a variable set", () => {
  it("records the definition settings set in the environment, and no others", () => {
    const c = readRunnerConfig({ SCAFFOLD_RUNNER_URL: "http://s", SCAFFOLD_RUNNER_TOKEN: "t", SCAFFOLD_RUNNER_BUILD_MODEL: "sonnet", SCAFFOLD_RUNNER_CONCURRENCY: "2", SCAFFOLD_RUNNER_POLL_SECONDS: "10", SCAFFOLD_RUNNER_REVIEW_MODEL: " " });
    expect([...c.setByEnv].sort()).toEqual(["build_model", "concurrency"]);
    expect(readRunnerConfig({ SCAFFOLD_RUNNER_URL: "http://s", SCAFFOLD_RUNNER_TOKEN: "t" }).setByEnv.size).toBe(0);
  });
});

describe("applySandboxSettings", () => {
  it("takes every setting no variable set, and says what changed", () => {
    const config = testConfig("/tmp/x");
    const applied = applySandboxSettings(config, { concurrency: 2, build_model: "sonnet", review_model: "opus", decision_model: "haiku", review_effort: "high", retry_limit: 1, run_budget_usd: null, task_budget_usd: null });
    expect(config).toMatchObject({ concurrency: 2, buildModel: "sonnet", reviewModel: "opus", decisionModel: "haiku", reviewEffort: "high", retryLimit: 1 });
    expect(applied).toEqual({ changed: ["concurrency 1 -> 2", "build_model opus -> sonnet", "decision_model sonnet -> haiku", "review_effort auto -> high", "retry_limit 2 -> 1"], warnings: [] });
    // auto reads as null (D76 (3)'s choice), and nothing changes the second time.
    expect(applySandboxSettings(config, { ...SANDBOX_SETTING_DEFAULTS, concurrency: 2, build_model: "sonnet", decision_model: "haiku", retry_limit: 1 }).changed).toEqual(["review_effort high -> auto"]);
    expect(config.reviewEffort).toBeNull();
  });

  it("keeps a setting a variable set", () => {
    const config = { ...testConfig("/tmp/x"), buildModel: "local-model", retryLimit: 0, setByEnv: new Set(["build_model", "retry_limit"] as const) };
    const applied = applySandboxSettings(config, { ...SANDBOX_SETTING_DEFAULTS, build_model: "sonnet", retry_limit: 0 });
    expect(config).toMatchObject({ buildModel: "local-model", retryLimit: 0 });
    expect(applied.changed).toEqual(["build_model stays local-model (SCAFFOLD_RUNNER_BUILD_MODEL is set; the definition says sonnet)"]);
  });

  it("takes the budgets per run and per task (RUN-12), unless a variable set them", () => {
    const config = testConfig("/tmp/x");
    const applied = applySandboxSettings(config, { ...SANDBOX_SETTING_DEFAULTS, run_budget_usd: 5, task_budget_usd: 20 });
    expect(config).toMatchObject({ runBudgetUsd: 5, taskBudgetUsd: 20 });
    expect(applied.changed).toEqual(["run_budget_usd none -> $5.00", "task_budget_usd none -> $20.00"]);
    // A budget the definition drops is no budget again.
    expect(applySandboxSettings(config, { ...SANDBOX_SETTING_DEFAULTS, run_budget_usd: 5 }).changed).toEqual(["task_budget_usd $20.00 -> none"]);
    const local = { ...testConfig("/tmp/x"), setByEnv: new Set(["task_budget_usd"] as const) };
    expect(applySandboxSettings(local, { ...SANDBOX_SETTING_DEFAULTS, task_budget_usd: 20 }).changed).toEqual(["task_budget_usd stays none (SCAFFOLD_RUNNER_TASK_BUDGET_USD is set; the definition says $20.00)"]);
    expect(local.taskBudgetUsd).toBeNull();
  });

  it("clamps a concurrency above 3 to 3, with a warning, unless the variable set it", () => {
    const config = testConfig("/tmp/x");
    const applied = applySandboxSettings(config, { ...SANDBOX_SETTING_DEFAULTS, concurrency: 7 });
    expect(config.concurrency).toBe(3);
    expect(applied.warnings).toEqual(["the definition's concurrency is 7, but a runner works on 1 to 3 tasks at once (D76 (1)); using 3"]);
    const local = { ...testConfig("/tmp/x"), concurrency: 2, setByEnv: new Set(["concurrency"] as const) };
    expect(applySandboxSettings(local, { ...SANDBOX_SETTING_DEFAULTS, concurrency: 7 }).warnings).toEqual([]);
    expect(local.concurrency).toBe(2);
  });
});

describe("a runner started with a stored sandbox definition", () => {
  it("registers with the definition's version, uses its settings, and takes an edit at the next registration", async () => {
    h = await harness();
    const { lines, log } = capture();
    await h.svc.services.sandboxes.create(h.svc.services, { name: "box", settings: { concurrency: 5, build_model: "sonnet", decision_model: "haiku", review_effort: "low", retry_limit: 1 } });
    Object.assign(h.deps, { log });
    Object.assign(h.deps.config, { sandbox: "box" });

    await h.runner.register();
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox: "box", sandbox_version: 1 });
    expect(h.deps.config).toMatchObject({ concurrency: 3, buildModel: "sonnet", reviewModel: "opus", decisionModel: "haiku", reviewEffort: "low", retryLimit: 1 });
    expect(lines).toContainEqual({ level: "error", line: `sandbox definition "box" v1: the definition's concurrency is 5, but a runner works on 1 to 3 tasks at once (D76 (1)); using 3` });

    // The runs read them: the build agent runs on the definition's model, the review at its effort.
    await h.runner.tick();
    expect(h.agents.buildRequests[0]).toMatchObject({ model: "sonnet" });
    expect(h.agents.reviewRequests[0]).toMatchObject({ effort: "low" });

    await h.svc.services.sandboxes.update(h.svc.services, "box", { settings: { concurrency: 2, build_model: null } });
    await h.runner.register();
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox_version: 2 });
    expect(h.deps.config).toMatchObject({ concurrency: 2, buildModel: "opus" });
    expect(lines.at(-2)).toEqual({ level: "info", line: `sandbox definition "box" v2: concurrency 3 -> 2; build_model sonnet -> opus` });

    // Budgets set on the definition are enforced and reported at the next registration (RUN-12).
    await h.svc.services.sandboxes.update(h.svc.services, "box", { settings: { run_budget_usd: 4, task_budget_usd: 10 } });
    await h.runner.register();
    expect(h.deps.config).toMatchObject({ runBudgetUsd: 4, taskBudgetUsd: 10 });
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox_version: 3, run_budget_usd: 4, task_budget_usd: 10 });
  });

  it("keeps a setting a SCAFFOLD_RUNNER_* variable set", async () => {
    h = await harness();
    await h.svc.services.sandboxes.create(h.svc.services, { name: "box", settings: { build_model: "sonnet", retry_limit: 1 } });
    Object.assign(h.deps.config, { sandbox: "box", buildModel: "local-model", setByEnv: new Set(["build_model"]) });
    await h.runner.register();
    expect(h.deps.config).toMatchObject({ buildModel: "local-model", retryLimit: 1 });
  });

  it("registers without a version, on its own settings, when the definition isn't stored", async () => {
    h = await harness();
    const { lines, log } = capture();
    Object.assign(h.deps, { log });
    Object.assign(h.deps.config, { sandbox: "nowhere" });
    await h.runner.register();
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox: "nowhere", sandbox_version: null });
    expect(h.deps.config).toMatchObject({ concurrency: 1, buildModel: "opus", retryLimit: 2 });
    expect(lines[0]).toMatchObject({ level: "error", line: expect.stringContaining(`sandbox definition "nowhere" isn't stored in scaffold`) });
  });

  it("registers without a version when the name can't name a definition, or the server has no such route", async () => {
    for (const sandbox of ["my_box", "local sandbox", "a/b"]) {
      h = await harness();
      const { lines, log } = capture();
      Object.assign(h.deps, { log });
      Object.assign(h.deps.config, { sandbox });
      await h.runner.register();
      expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox, sandbox_version: null });
      expect(lines[0]).toMatchObject({ level: "error", line: expect.stringContaining(`sandbox definition "${sandbox}" can't be read`) });
      await h.close();
      h = undefined;
    }

    // A scaffold older than RUN-9 answers the route with Hono's plain 404.
    h = await harness();
    const { lines, log } = capture();
    Object.assign(h.deps, { log, api: Object.assign(Object.create(h.deps.api), { sandbox: async () => Promise.reject(new ScaffoldApiError(404, "HTTP_404", "Not Found")) }) });
    Object.assign(h.deps.config, { sandbox: "box" });
    await h.runner.register();
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox: "box", sandbox_version: null });
    expect(lines[0]).toMatchObject({ level: "error", line: expect.stringContaining("a server older than RUN-9") });
  }, 30_000);

  it("fails the registration, for the loop to retry, when reading the definition hits a transient error", async () => {
    h = await harness();
    Object.assign(h.deps, { api: Object.assign(Object.create(h.deps.api), { sandbox: async () => Promise.reject(new ScaffoldApiError(503, "HTTP_503", "Service Unavailable")) }) });
    Object.assign(h.deps.config, { sandbox: "box" });
    await expect(h.runner.register()).rejects.toThrow("Service Unavailable");
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ sandbox: null });
  });
});
