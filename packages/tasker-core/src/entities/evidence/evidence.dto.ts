import type { EvidenceStatus } from "./evidence-status.js";

/**
 * An asset referenced by a section, with what Docs says about it now (through the `AssetPort`).
 * When Docs isn't loaded, or the asset no longer exists, only `asset` and `caption` are known.
 */
export interface EvidenceAssetDTO {
  /** `asset://ast_...` */
  asset: string;
  caption: string | null;
  /** `pending` (still uploading), `ready`, `failed` (its upload expired unused), or null when unknown. */
  status: string | null;
  media_type: string | null;
  filename: string | null;
  title: string | null;
  width: number | null;
  height: number | null;
  /** Where the server serves the bytes; null when unknown. */
  content_url: string | null;
  /** Present (true) only when the asset can't be found any more. */
  missing?: true;
}

interface SectionBase {
  id: string;
  title: string | null;
}

export interface BeforeAfterSectionDTO extends SectionBase {
  kind: "before_after";
  before: EvidenceAssetDTO[];
  after: EvidenceAssetDTO[];
  caption: string | null;
}

export interface ImagesSectionDTO extends SectionBase {
  kind: "images";
  images: EvidenceAssetDTO[];
  caption: string | null;
}

export interface TestRunSectionDTO extends SectionBase {
  kind: "test_run";
  command: string;
  passed: boolean;
  exit_code: number | null;
  summary: string | null;
  /** The last 64 KB of the output. */
  output: string | null;
  /** True when `output` was cut to its last 64 KB. */
  output_truncated: boolean;
  output_asset: EvidenceAssetDTO | null;
}

export interface NoteSectionDTO extends SectionBase {
  kind: "note";
  markdown: string;
}

export interface LinkSectionDTO extends SectionBase {
  kind: "link";
  /** The readable form (`task://WEB-12`, `doc://arch/overview`, `https://...`). */
  url: string;
  label: string | null;
  /** The linked object's title, when its scheme is checked and it exists. */
  link_title: string | null;
  /** Present (true) only when a checked link's object no longer exists. */
  missing?: true;
}

/** One section of a record: one union member per kind (evidence-section-kind.ts). */
export type EvidenceSectionDTO = BeforeAfterSectionDTO | ImagesSectionDTO | TestRunSectionDTO | NoteSectionDTO | LinkSectionDTO;

/** An evidence record in full: add_evidence, update_evidence, get_task's `evidence`. */
export interface EvidenceDTO {
  id: string;
  task_ref: string;
  title: string;
  summary: string | null;
  status: EvidenceStatus;
  /** The record this one replaced. */
  supersedes: string | null;
  /** The record that replaced this one, when superseded. */
  superseded_by: string | null;
  withdrawn_reason: string | null;
  withdrawn_by: string | null;
  withdrawn_at: string | null;
  sections: EvidenceSectionDTO[];
  created_by: string;
  created_at: string;
  updated_at: string;
  /** Pass as `expected_version` to update_evidence. */
  version: number;
}

/** A superseded or withdrawn record on get_task: one line of history. */
export interface EvidenceLineDTO {
  id: string;
  title: string;
  status: EvidenceStatus;
  /** e.g. "superseded by evd_... (2 before/after, 1 test run (passed))" or "withdrawn: wrong branch". */
  line: string;
  created_by: string;
  created_at: string;
}

/** What evidence adds to task summaries. */
export interface EvidenceSummaryPart {
  /** Current evidence records; present only when the task has some. */
  evidence_count?: number;
}

/** What evidence adds to get_task. */
export interface EvidenceDetailPart {
  /** Current records in full, oldest first (empty when there are none). */
  evidence: EvidenceDTO[];
  /** Superseded and withdrawn records, one line each, oldest first. */
  evidence_history: EvidenceLineDTO[];
}
