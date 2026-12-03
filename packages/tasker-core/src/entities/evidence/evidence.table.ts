export interface EvidenceTable {
  id: string;
  task_id: string;
  title: string;
  summary: string | null;
  /** current | superseded | withdrawn (evidence-status.ts) */
  status: string;
  /** The earlier record this one replaced (on the same task). */
  supersedes_id: string | null;
  withdrawn_reason: string | null;
  withdrawn_by: string | null;
  withdrawn_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** Bumped on every change; `expected_version` is checked against it. */
  version: number;
}

export interface EvidenceSectionsTable {
  id: string;
  evidence_id: string;
  position: number;
  /** One of EVIDENCE_SECTION_KINDS. */
  kind: string;
  title: string | null;
  /** JSON text: the kind's body as stored (asset and link refs in their stable form). */
  body: string;
}
