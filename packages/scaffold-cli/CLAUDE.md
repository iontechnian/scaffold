# scaffold-cli: notes for agents

The layout of `@scaffold/cli`, the `scaffold` command (docs/suite/instance.md §4, decisions.md D89). Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

**It installs on its own** (`npm i -g @scaffold/cli`): no runtime dependencies.
- Its HTTP client is Node's `fetch`; the DTO types come from `@scaffold/platform-core`, `tasker-core`, `github-core` and `runner-core` as `import type` only (dev dependencies, erased by the build).
- `test/package.test.ts` checks the package has no `dependencies` and that `dist` imports only `node:` modules and its own files. So don't import a core package's runtime code here: copy what you need, as `src/env.ts` does with `readEnv` (tested against platform-core's).

## Layout

- `src/main.ts`: the bin.
- `src/cli.ts`: `runCli(argv, io)`, the usage, the dispatch to a command group, and errors printed as `CODE: message` plus the hint (exit 1; usage errors exit 2). `scaffold server ...` is passed on untouched before any option parsing.
- `src/io.ts`: `CliIo`, injectable so tests run the CLI in memory; `processIo()` is the real one. It holds output, env, `fetch`, `readSecret`, `readText`, whether stdin is a terminal, the config file, `openBrowser`, `sleep` between polls, `machineName` for the token's label, `runServer`.
- `src/read-text.ts`: `readText`: `--file`, else stdin, a terminal refused.
- `src/read-secret.ts`: reads a token or password without echo on a terminal, else stdin's first line; never argv (scaffold-server's `host/read-secret.ts` is the same reader).
- `src/open-browser.ts`: opens the sign-in approval URL.
- `src/table.ts`: the short tables.
- `src/api/`: `ApiClient` (bearer token, JSON, `ApiError` with the server's code, message and hint; unreachable servers and non-JSON answers get their own codes), the `Fetch` type.
- `src/profile/`:
  - `profile-store.ts`: `~/.scaffold/cli.json`, `{ profiles: { <name>: { url, token } } }`, written 0600 in a 0700 dir through a temp file and rename.
  - `target.ts`: `resolveTarget`: `--profile`, else "default", with `SCAFFOLD_URL`/`SCAFFOLD_TOKEN` read through `readEnv` overriding it; a stored token is only sent to its stored URL, so `SCAFFOLD_URL` naming another server needs `SCAFFOLD_TOKEN` too; `normalizeUrl`.

## `src/commands/`

Admin checks are the server's; the CLI only passes on the error and its hint. `scaffold-admin` and `tasker-admin` are scaffold-server's aliases of this command.
- `context.ts`: the shared options, `CommandContext` with the target, the client and `print`, which prints the DTO for `--json`.
- `session.ts`: `login`, `logout`, `whoami`.
  - `login` is checked with `GET /api/session` before the profile is saved.
  - On a terminal its token is approved in the browser (D97): `POST /api/cli-login/start` without a token, `approvalUrl` opened with `src/open-browser.ts` and printed on stderr, then `/api/cli-login/poll` every interval until approved or denied.
  - With `--token` or a non-terminal stdin the token is pasted.
- `token.ts`: `/api/tokens`; `create --issue` is `/api/tokens/issue`.
- `user.ts`: `/api/users`; a new password is asked twice on a terminal.
- `server-bin.ts`: scaffold-server's bin resolved beside the CLI, else `scaffold-server` on the PATH, else how to get it.
- `runner.ts`: `/api/runners`.
- `run.ts`: `run list <TASK>`, `run end`.
- `sandbox.ts`: `apply` reads the definition file and PUTs it to `/api/sandboxes/<its name>`, where the server refuses unknown fields.
- `prompt.ts`: `/api/prompts`; `set` reads the prompt first so an `--arg`, `--title` or `--description` left out keeps the current one.
- `playbook.ts`: `/api/playbooks`, `/api/playbook-overrides`.
- `settings.ts`: process settings, `/api/process`.
- `github.ts`: the connection, its token from `SCAFFOLD_GITHUB_TOKEN` or `readSecret`, never argv (D63).
- `github-repo.ts`.
- `github-sync.ts`: `sync` and `backfill`; a backfill whose connection drops (a long first run outlasting fetch's 300 s, or a proxy) is reported as safe to run again.

A new command group: one file in `src/commands/` with its usage and a `run<Group>Command(ctx)`, one line in `cli.ts`, its options in `CLI_OPTIONS`, and its routes in scaffold-server if they don't exist yet.

## Tests

`test/harness.ts`: the CLI against scaffold-server's built routes and auth on a test database, as scaffold-runner's do. Prompts are answered from a list, `stdin` is what `readText` reads, files go in `h.dir`, `runServer` and opened URLs are recorded, and `onSleep` runs at each wait between polls (where a browser sign-in test approves the request).
