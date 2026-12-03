import { z } from "zod";
import { PROCESS_SETTING_NAMES } from "./process-settings.js";

export const getProcessSettingsShape = {
  space: z.string().optional().describe("Space key or id; omit for the instance-wide settings."),
};

export const setProcessSettingShape = {
  space: z.string().optional().describe("Space key or id; omit to set it instance-wide (every space without its own value)."),
  name: z.enum(PROCESS_SETTING_NAMES as [string, ...string[]]).describe(`The setting: ${PROCESS_SETTING_NAMES.join(", ")}.`),
  value: z.boolean().nullable().describe("true or false, or null to remove this level's value so the instance value (or the default) applies again."),
};

export type GetProcessSettingsInput = z.infer<z.ZodObject<typeof getProcessSettingsShape>>;
export type SetProcessSettingInput = z.infer<z.ZodObject<typeof setProcessSettingShape>>;
