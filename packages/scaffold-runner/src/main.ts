#!/usr/bin/env node
// scaffold-runner: builds, checks, reviews and hands off the released tasks of the spaces assigned
// to it (docs/suite/runner.md §5). Run it in the sandbox from the main checkout; settings in
// docs/sandbox.md ("The runner").
import { readFileSync } from "node:fs";
import { SdkAgents } from "./agents/sdk-agents.js";
import { readClaudeToken } from "./config/claude-token.js";
import { readRunnerConfig } from "./config/runner-config.js";
import { GhCli } from "./github/gh-cli.js";
import { consoleLog } from "./log.js";
import { ScriptsRepo } from "./repo/scripts-repo.js";
import { SerialRepo } from "./repo/serial-repo.js";
import { FileRunNotes } from "./run/run-notes.js";
import { Runner } from "./runner.js";
import { HttpScaffoldApi } from "./scaffold/scaffold-api.js";

const version = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

let runner: Runner;
try {
  const config = readRunnerConfig();
  const claude = readClaudeToken();
  consoleLog.info(`scaffold-runner ${version}: Claude token from ${claude.source}; repo ${config.repoDir}`);
  const api = new HttpScaffoldApi(config.scaffoldUrl, config.scaffoldToken);
  const agents = new SdkAgents({ cwd: config.repoDir, claudeToken: claude.token, scaffoldMcpUrl: `${config.scaffoldUrl}/mcp`, scaffoldToken: config.scaffoldToken, version, log: consoleLog });
  runner = new Runner({ api, gh: new GhCli(config.repoDir, undefined, undefined, consoleLog), repo: new SerialRepo(new ScriptsRepo(config.repoDir)), agents, notes: new FileRunNotes(config.stateDir), config, log: consoleLog }, version);
} catch (e) {
  consoleLog.error((e as Error).message);
  process.exit(2);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Commands run in their own process groups (exec.ts), so they don't get the signal; a second
    // one exits at once, and the exit kills them.
    if (runner.stopped) {
      consoleLog.info(`${signal} again: exiting now; running commands are killed`);
      process.exit(130);
    }
    consoleLog.info(`${signal}: stopping after the current step (send it again to exit now)`);
    runner.stop();
  });
}
await runner.loop();
