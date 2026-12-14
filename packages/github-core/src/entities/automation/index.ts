export { automationState, type AutomationState } from "./automation-state.js";
export { linkValue, type LinkValue } from "./link-value.js";
export { decide, type Decision, type LinkEvent, type TaskSituation } from "./automation-rules.js";
export { GITHUB_PROCESS_SETTINGS, PR_MERGED_MOVES_TO_DONE, PR_OPENED_MOVES_TO_REVIEW } from "./automation-settings.js";
export { GITHUB_PERSONA } from "./github-persona.js";
export type { AutomationRunDTO } from "./automation-run.dto.js";
export type { AutomationTaskerServices } from "./automation-services.port.js";
export { PrAutomationService } from "./pr-automation.js";
export { runPrAutomation, settlePrAutomation, type AutomationHandle, type AutomationHostServices } from "./run-automation.js";
