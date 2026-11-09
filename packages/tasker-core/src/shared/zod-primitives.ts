import { z } from "zod";

/** Zod building blocks shared by several entities' input shapes. */

export const taskRef = z
  .string()
  .min(1)
  .describe('Task reference like "WEB-12" (preferred) or a raw task id "tsk_...".');

export const isoDate = z
  .string()
  .describe('ISO-8601 date or datetime, e.g. "2026-11-20" or "2026-11-20T17:00:00Z".');

export const spaceRef = z.string().min(1).describe('Space key (e.g. "WEB"), name, or id.');

export const describedText = z
  .string()
  .max(2000)
  .nullable()
  .optional()
  .describe("Plain-language explanation for humans and agents of what this is for and when to use it. Empty or null clears it.");
