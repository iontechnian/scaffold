/**
 * A record is `current` until a newer one replaces it (`superseded`, via add_evidence's
 * `supersedes`) or it is taken back (`withdrawn`, with a reason).
 */
export const EVIDENCE_STATUSES = ["current", "superseded", "withdrawn"] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];
