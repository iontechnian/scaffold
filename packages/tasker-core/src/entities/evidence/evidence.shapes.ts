import { taskRef } from "@scaffold/platform-core";
import { z } from "zod";
import { MAX_SECTIONS, sectionInput } from "./evidence-section-kind.js";

const evidenceId = z.string().regex(/^evd_[0-9a-z]+$/, 'An evidence id looks like "evd_...".').describe('An evidence record id "evd_..." (from add_evidence or get_task\'s `evidence`).');
const sections = z.array(sectionInput).min(1).max(MAX_SECTIONS);

export const addEvidenceShape = {
  task: taskRef,
  title: z.string().trim().min(1).max(200).describe('What this record proves, e.g. "Login form validation". One record per thing being proven.'),
  summary: z.string().max(2000).optional().describe("One or two sentences (markdown) on what was shown."),
  sections: sections.describe("The proof, in the order a reviewer should read it."),
  supersedes: evidenceId
    .optional()
    .describe("A current record on the same task that this one replaces (e.g. a new round after review feedback); it is kept as superseded history."),
};

export const updateEvidenceShape = {
  evidence: evidenceId,
  title: z.string().trim().min(1).max(200).optional().describe("A new title."),
  summary: z.string().max(2000).nullable().optional().describe("A new summary; null clears it."),
  sections: sections.optional().describe("Replaces every section of the record, in this order."),
  expected_version: z.number().int().optional().describe("Optimistic lock: fail with CONFLICT if the record changed since you read this version."),
};

export const withdrawEvidenceShape = {
  evidence: evidenceId,
  reason: z.string().trim().min(1).max(1000).describe("Why the record no longer holds, e.g. \"Screenshots were of the wrong branch\"."),
};

export const listEvidenceShape = {
  task: taskRef,
};

export type AddEvidenceInput = z.infer<z.ZodObject<typeof addEvidenceShape>>;
export type UpdateEvidenceInput = z.infer<z.ZodObject<typeof updateEvidenceShape>>;
export type WithdrawEvidenceInput = z.infer<z.ZodObject<typeof withdrawEvidenceShape>>;
export type ListEvidenceInput = z.infer<z.ZodObject<typeof listEvidenceShape>>;
