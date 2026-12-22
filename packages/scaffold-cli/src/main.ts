#!/usr/bin/env node
// The `scaffold` command (docs/suite/instance.md §4, decisions.md D89). It installs on its own: no
// runtime dependencies beyond Node itself (its HTTP client is Node's fetch).
import { runCli } from "./cli.js";
import { processIo } from "./io.js";

process.exitCode = await runCli(process.argv.slice(2), processIo());
