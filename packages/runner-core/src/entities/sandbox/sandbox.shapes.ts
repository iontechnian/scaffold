import { z } from "zod";
import { REVIEW_EFFORTS } from "./sandbox-settings.js";
import { SANDBOX_NAME_RULE } from "./sandbox-name.js";

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
const SECRET = /^[A-Z][A-Z0-9_]{0,127}$/;

const list = <T extends z.ZodTypeAny>(item: T, max: number) => z.array(item).max(max);

/** The fields a definition holds besides its name, shared by create and update (where each is optional). */
const fields = {
  description: z.string().trim().max(2000).nullable().describe("What the sandbox is for, in a sentence or two. null clears it."),
  spaces: list(z.string().trim().min(1).max(100), 50).describe("The spaces the sandbox serves, by key (e.g. TASKER). When `repos` is empty, their GitHub repos are the ones cloned (decisions.md D64)."),
  repos: list(z.string().trim().regex(REPO, "a GitHub repo as owner/name"), 20).describe("Repos to clone, as GitHub's owner/name (e.g. acme/web). Empty: the repos of `spaces`."),
  image: z.string().trim().min(1).max(200).nullable().describe("The base image or toolchain the sandbox starts from, e.g. node:26-bookworm. null when unset."),
  toolchain: list(z.string().trim().min(1).max(100), 50).describe("Tools installed on top of the image, by name, e.g. gh, @anthropic-ai/claude-code, playwright-chromium."),
  setup: list(z.string().trim().min(1).max(2000), 50).describe("Setup commands, run in order in the repo's checkout once it is cloned, e.g. npm ci && npm run build."),
  allowlist: list(z.string().trim().toLowerCase().regex(HOST, "a hostname such as registry.npmjs.org"), 200).describe("Hostnames the sandbox's firewall lets through (ports 22, 80 and 443); everything else is blocked."),
  secrets: list(z.string().trim().regex(SECRET, "an environment variable name in UPPER_SNAKE_CASE"), 50).describe("The secrets the sandbox needs, by environment variable name only (e.g. GH_TOKEN). Never values: the launcher holds those."),
};

const settingFields = {
  concurrency: z.number().int().min(1).max(10).describe("Tasks the runner works at once (default 1)."),
  build_model: z.string().trim().min(1).max(100).describe("Build and follow-up agents' model (default opus)."),
  review_model: z.string().trim().min(1).max(100).describe("Review agents' model (default opus)."),
  decision_model: z.string().trim().min(1).max(100).describe("Decision agents' model (default sonnet)."),
  review_effort: z.enum(REVIEW_EFFORTS).describe("Review effort: auto (the default: medium, high for storage, migrations, auth or permissions), low, medium or high."),
  retry_limit: z.number().int().min(0).max(10).describe("Follow-up builds for findings or failing checks before the task is parked (default 2)."),
  run_budget_usd: z.number().positive().max(2_000).describe("The most one run (an attempt at a task) may cost, in USD, before the runner parks the task (decisions.md D85), up to 2000. Unset: no budget."),
  task_budget_usd: z.number().positive().max(2_000).describe("The most a task may cost over all its runs, in USD, before the runner parks it (decisions.md D85), up to 2000. Unset: no budget."),
};

const EXPECTED_VERSION_TEXT = "Fail with CONFLICT unless the definition is still at this version (its `version` when you read it).";
const SETTINGS_TEXT = "Runner settings; a setting left out reads as its default (decisions.md D76).";

/** `POST /api/sandboxes`: a new definition, at version 1 (CONFLICT when the name is taken; `apply` doesn't care). */
export const createSandboxShape = {
  name: z.string().trim().min(1).max(64).describe(`The definition's name, unique on this server: ${SANDBOX_NAME_RULE}. A runner made from it reports this name as its sandbox.`),
  description: fields.description.optional(),
  spaces: fields.spaces.optional(),
  repos: fields.repos.optional(),
  image: fields.image.optional(),
  toolchain: fields.toolchain.optional(),
  setup: fields.setup.optional(),
  allowlist: fields.allowlist.optional(),
  secrets: fields.secrets.optional(),
  settings: z.object(settingFields).partial().strict().optional().describe(SETTINGS_TEXT),
};
export type CreateSandboxInput = z.infer<z.ZodObject<typeof createSandboxShape>>;

/**
 * `PATCH /api/sandboxes/:sandbox` (small edits, e.g. from the web app): each field given
 * replaces the stored one (lists whole); `settings` is merged, a setting set to null goes back to its
 * default. The name doesn't change.
 */
export const updateSandboxShape = {
  description: fields.description.optional(),
  spaces: fields.spaces.optional(),
  repos: fields.repos.optional(),
  image: fields.image.optional(),
  toolchain: fields.toolchain.optional(),
  setup: fields.setup.optional(),
  allowlist: fields.allowlist.optional(),
  secrets: fields.secrets.optional(),
  settings: z
    .object(Object.fromEntries(Object.entries(settingFields).map(([k, v]) => [k, v.nullable()])) as { [K in keyof typeof settingFields]: z.ZodNullable<(typeof settingFields)[K]> })
    .partial()
    .strict()
    .optional()
    .describe(`${SETTINGS_TEXT} Merged into the stored ones; null puts one back to its default.`),
  expected_version: z.number().int().min(1).optional().describe(EXPECTED_VERSION_TEXT),
};
export type UpdateSandboxInput = z.infer<z.ZodObject<typeof updateSandboxShape>>;

/**
 * `PUT /api/sandboxes/:sandbox`, `scaffold-admin sandbox apply --file` (decisions.md D90): the whole
 * definition, as in sandbox/definition.json. Creates it at version 1, or makes the stored one match
 * exactly: a field left out goes back to its default (empty, null, no settings set) and `settings`
 * is replaced whole, not merged.
 */
export const applySandboxShape = {
  name: createSandboxShape.name
    .optional()
    .describe(`The definition's name: ${SANDBOX_NAME_RULE}. Required in a file; over PUT the path names it, and a name given here must be the same.`),
  description: fields.description.optional().describe("What the sandbox is for. Left out or null: none."),
  spaces: fields.spaces.optional().describe(`${fields.spaces.description} Left out: none.`),
  repos: fields.repos.optional().describe(`${fields.repos.description} Left out: none.`),
  image: fields.image.optional().describe("The base image or toolchain the sandbox starts from, e.g. node:26-bookworm. Left out or null: unset."),
  toolchain: fields.toolchain.optional().describe(`${fields.toolchain.description} Left out: none.`),
  setup: fields.setup.optional().describe(`${fields.setup.description} Left out: none.`),
  allowlist: fields.allowlist.optional().describe(`${fields.allowlist.description} Left out: none.`),
  secrets: fields.secrets.optional().describe(`${fields.secrets.description} Left out: none.`),
  settings: z.object(settingFields).partial().strict().optional().describe(`${SETTINGS_TEXT} Replaces the stored settings whole: one left out goes back to its default.`),
  expected_version: z.number().int().min(1).optional().describe(`${EXPECTED_VERSION_TEXT} Leave it out to create a definition.`),
};
export type ApplySandboxInput = z.infer<z.ZodObject<typeof applySandboxShape>>;
