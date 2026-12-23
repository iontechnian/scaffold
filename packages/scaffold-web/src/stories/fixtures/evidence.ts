// Story fixtures: evidence records (get_task's `evidence` and `evidence_history`), their sections and assets.
import type { EvidenceAssetDTO, EvidenceDTO, EvidenceLineDTO, EvidenceSectionDTO } from "../../api";
import type { DraftAsset, DraftSection } from "../../task-evidence/evidence-draft";
import { screenshotUrl } from "./docs";

const at = "2026-12-07T12:00:00.000Z";

/** A placeholder screenshot with a label and a background, inline so no request leaves the story. */
export const screenshot = (label: string, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="${fill}"/><rect x="220" y="90" width="200" height="180" rx="8" fill="#334155"/><text x="320" y="185" fill="#e2e8f0" font-family="sans-serif" font-size="20" text-anchor="middle">${label}</text></svg>`,
  )}`;

export const beforeUrl = screenshot("Before", "#3f1d1d");
export const afterUrl = screenshot("After", "#14321f");

/** A ready 640×360 image unless patched. */
export function evidenceAsset(patch: Partial<EvidenceAssetDTO> = {}): EvidenceAssetDTO {
  return { asset: "asset://ast_1", caption: null, status: "ready", media_type: "image/svg+xml", filename: "sign-in.svg", title: "Sign-in screen", width: 640, height: 360, content_url: screenshotUrl, ...patch };
}

export const beforeAsset = evidenceAsset({ asset: "asset://ast_before", filename: "before.svg", title: "Sign-in, before", content_url: beforeUrl, caption: "The error overlaps the field" });
export const afterAsset = evidenceAsset({ asset: "asset://ast_after", filename: "after.svg", title: "Sign-in, after", content_url: afterUrl, caption: "The error sits under the field" });
export const pendingAsset = evidenceAsset({ asset: "asset://ast_pending", status: "pending", content_url: null, title: null, filename: "mobile.png", width: 390, height: 844 });
export const failedAsset = evidenceAsset({ asset: "asset://ast_failed", status: "failed", content_url: null, title: null, filename: "tablet.png" });
export const missingAsset: EvidenceAssetDTO = { asset: "asset://ast_gone", caption: null, status: null, media_type: null, filename: null, title: null, width: null, height: null, content_url: null, missing: true };
export const unknownAsset: EvidenceAssetDTO = { ...missingAsset, asset: "asset://ast_unknown", missing: undefined };
export const logAsset = evidenceAsset({ asset: "asset://ast_log", media_type: "text/plain", filename: "vitest.log", title: null, width: null, height: null, content_url: "data:text/plain,ok" });

export const testOutput = ` ✓ test/sign-in.test.ts (12 tests) 340ms
 ✓ test/magic-link.test.ts (8 tests) 210ms
 ✓ test/session.test.ts (22 tests) 512ms

 Test Files  3 passed (3)
      Tests  42 passed (42)`;

export const beforeAfterSection: Extract<EvidenceSectionDTO, { kind: "before_after" }> = {
  id: "sec_ba",
  kind: "before_after",
  title: "Error message",
  before: [beforeAsset],
  after: [afterAsset],
  caption: "The validation error now sits under the email field.",
};
export const imagesSection: Extract<EvidenceSectionDTO, { kind: "images" }> = {
  id: "sec_img",
  kind: "images",
  title: "Other screens",
  images: [evidenceAsset({ asset: "asset://ast_2", caption: "Desktop" }), evidenceAsset({ asset: "asset://ast_3", caption: "Dark mode", content_url: screenshot("Dark mode", "#0f172a") })],
  caption: "Both themes.",
};
export const testRunSection: Extract<EvidenceSectionDTO, { kind: "test_run" }> = {
  id: "sec_test",
  kind: "test_run",
  title: null,
  command: "npm test -w @acme/web",
  passed: true,
  exit_code: 0,
  summary: "42 passed, 0 failed",
  output: testOutput,
  output_truncated: false,
  output_asset: logAsset,
};
export const failedTestRunSection: Extract<EvidenceSectionDTO, { kind: "test_run" }> = {
  ...testRunSection,
  id: "sec_test_failed",
  command: "npx playwright test sign-in",
  passed: false,
  exit_code: 1,
  summary: "3 passed, 1 failed",
  output: "  ✘ sign-in › shows the error under the field (2.1s)\n\n  1 failed\n  3 passed",
  output_truncated: true,
  output_asset: null,
};
export const noteSection: Extract<EvidenceSectionDTO, { kind: "note" }> = {
  id: "sec_note",
  kind: "note",
  title: "How it was checked",
  markdown: "Signed in with a **wrong address** on Chrome and Firefox; the error shows under the field in both.",
};
export const linkSection: Extract<EvidenceSectionDTO, { kind: "link" }> = {
  id: "sec_link",
  kind: "link",
  title: null,
  url: "https://github.com/acme/web/pull/48",
  label: "Pull request #48",
  link_title: null,
};

/** A current record with one section of each kind unless patched. */
export function evidenceRecord(patch: Partial<EvidenceDTO> = {}): EvidenceDTO {
  return {
    id: "evd_1",
    task_ref: "WEB-2",
    title: "Sign-in error placement",
    summary: "The error message moved under the email field; tests pass.",
    status: "current",
    supersedes: null,
    superseded_by: null,
    withdrawn_reason: null,
    withdrawn_by: null,
    withdrawn_at: null,
    sections: [beforeAfterSection, testRunSection, noteSection, linkSection],
    created_by: "claude-code",
    created_at: at,
    updated_at: at,
    version: 1,
    ...patch,
  };
}

/** A superseded and a withdrawn record, in full (`api.listEvidence` returns them with the current ones). */
export const supersededRecord = evidenceRecord({ id: "evd_0", title: "Sign-in error placement", status: "superseded", superseded_by: "evd_1", sections: [failedTestRunSection], created_at: "2026-12-06T12:00:00.000Z", updated_at: at });
export const withdrawnRecord = evidenceRecord({
  id: "evd_w",
  title: "Mobile layout",
  status: "withdrawn",
  withdrawn_reason: "Screenshots of the wrong branch.",
  withdrawn_by: "sam",
  withdrawn_at: at,
  sections: [imagesSection],
  created_at: "2026-12-06T15:00:00.000Z",
  updated_at: at,
});

/** The same two as get_task's history lines. */
export const evidenceHistory: EvidenceLineDTO[] = [
  { id: "evd_0", title: "Sign-in error placement", status: "superseded", line: "Sign-in error placement: superseded by evd_1 (1 test run (failed))", created_by: "claude-code", created_at: "2026-12-06T12:00:00.000Z" },
  { id: "evd_w", title: "Mobile layout", status: "withdrawn", line: "withdrawn: Screenshots of the wrong branch.", created_by: "claude-code", created_at: "2026-12-06T15:00:00.000Z" },
];

/** An uploaded file in the add-evidence form. */
export function draftAsset(patch: Partial<DraftAsset> = {}): DraftAsset {
  return { uri: "asset://ast_1", name: "sign-in.svg", content_url: screenshotUrl, media_type: "image/svg+xml", caption: "", ...patch };
}

/** One section of the add-evidence form, of each kind, filled in. */
export const draftSections = {
  before_after: { key: "s_ba", kind: "before_after", title: "Error message", before: [draftAsset({ uri: "asset://ast_before", name: "before.svg", content_url: beforeUrl })], after: [draftAsset({ uri: "asset://ast_after", name: "after.svg", content_url: afterUrl, caption: "Under the field" })], caption: "" },
  images: { key: "s_img", kind: "images", title: "", images: [], caption: "" },
  test_run: { key: "s_test", kind: "test_run", title: "", command: "npm test", passed: true, exit_code: "0", summary: "42 passed, 0 failed", output: "" },
  note: { key: "s_note", kind: "note", title: "How it was checked", markdown: "Checked on **Chrome** and Firefox." },
  link: { key: "s_link", kind: "link", title: "", url: "https://github.com/acme/web/pull/48", label: "Pull request #48" },
} satisfies Record<DraftSection["kind"], DraftSection>;
