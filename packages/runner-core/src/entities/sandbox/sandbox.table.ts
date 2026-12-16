/**
 * `sandbox_definitions`: what a sandbox is made from (docs/suite/runner.md §2, decisions.md D83).
 * `name` is unique and lowercase. Lists and settings are JSON text (dialect-neutral). `version`
 * starts at 1 and goes up by one with every edit that changes something; a runner reports the name
 * and version it was made from (`runners.sandbox`, `runners.sandbox_version`).
 */
export interface SandboxDefinitionsTable {
  /** `sbx_...` */
  id: string;
  name: string;
  version: number;
  description: string | null;
  /** JSON array of Tasker space ids (`spc_...`), in the order given. */
  space_ids: string;
  /** JSON array of `owner/name`; empty means the spaces' repos. */
  repos: string;
  /** The base image, e.g. `node:26-bookworm`. */
  image: string | null;
  /** JSON array: tools installed on top of the image, by name. */
  toolchain: string;
  /** JSON array: setup commands, run in order in the repo's checkout. */
  setup: string;
  /** JSON array: hostnames the firewall lets through. */
  allowlist: string;
  /** JSON array: names of the secrets the sandbox needs (never values). */
  secrets: string;
  /** JSON object: the runner settings set here (`SandboxSettings`, partial); the rest are D76's defaults. */
  settings: string;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}
