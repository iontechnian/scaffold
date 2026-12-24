#!/usr/bin/env node
// `scaffold-admin` and `tasker-admin`: aliases of the `scaffold` CLI (decisions.md D89 (1), PLAT-21).
// They print a notice on stderr, so piped output (a token) stays clean, and run `scaffold` with the
// same arguments.
import { basename } from "node:path";
import { aliasNotice, runCli } from "./cli-alias.js";

const name = basename(process.argv[1] ?? "scaffold-admin").replace(/\.js$/, "");
console.error(aliasNotice(name === "tasker-admin" ? name : "scaffold-admin"));
process.exitCode = await runCli(process.argv.slice(2));
