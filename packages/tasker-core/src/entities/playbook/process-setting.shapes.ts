import { z } from "zod";

export const getProcessSettingsShape = {
  space: z.string().optional().describe("Space key or id; omit for the instance-wide settings."),
};

export const setProcessSettingShape = {
  space: z.string().optional().describe("Space key or id; omit to set it instance-wide (every space without its own value)."),
  // A string, not an enum: other modules add settings (TaskerNeeds.processSettings), so the service
  // checks the name against the loaded ones and lists them when it isn't one.
  name: z.string().min(1).describe("The setting's name, e.g. evidence_required_for_review; GET /api/spaces/:space/process and scaffold-admin process show list every loaded setting."),
  value: z.boolean().nullable().describe("true or false, or null to remove this level's value so the instance value (or the default) applies again."),
};

export type GetProcessSettingsInput = z.infer<z.ZodObject<typeof getProcessSettingsShape>>;
export type SetProcessSettingInput = z.infer<z.ZodObject<typeof setProcessSettingShape>>;
