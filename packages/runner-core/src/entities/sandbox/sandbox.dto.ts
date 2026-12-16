import type { SandboxSettings } from "./sandbox-settings.js";

/** A space a sandbox definition serves, as `SandboxDTO.spaces` lists it. */
export interface SandboxSpaceDTO {
  /** The space's key (its id when it can no longer be read). */
  key: string;
  name: string;
  archived: boolean;
  /** The space's GitHub repo (`owner/name`), or null when it has none or GitHub isn't loaded. */
  repo: string | null;
}

/**
 * A sandbox definition (docs/suite/runner.md §2, decisions.md D82): `GET /api/sandboxes`,
 * `GET /api/sandboxes/:sandbox`, what creating and editing answer, and `scaffold-admin sandbox show`.
 */
export interface SandboxDTO {
  /** `sbx_...` */
  id: string;
  name: string;
  /** `sandbox://<name>` */
  link: string;
  /** 1 when created, one more with every edit that changed something. */
  version: number;
  description: string | null;
  spaces: SandboxSpaceDTO[];
  /** The repos set on the definition; empty means the spaces' repos. */
  repos: string[];
  /** What a sandbox made from it clones: `repos`, or when that is empty the non-archived spaces' repos (D64), deduped in order. */
  clone: string[];
  image: string | null;
  toolchain: string[];
  setup: string[];
  allowlist: string[];
  /** Secret names only; never values. */
  secrets: string[];
  /** The settings set on the definition. */
  settings: Partial<SandboxSettings>;
  /** Every runner setting: the ones set, the rest D76's defaults. */
  runner_settings: SandboxSettings;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}
