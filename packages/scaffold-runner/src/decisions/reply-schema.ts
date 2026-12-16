/**
 * The JSON schema a decision agent's answer must match (runner.md §6: `{ decision, reason, payload }`),
 * for the SDK's structured output. Flat on purpose: the decision is an enum and the payload an
 * object whose fields each decision documents; the runner's zod schema then checks that the payload
 * fits the decision. The zod limits (lengths, counts) are repeated here, so the structured output
 * steers the agent away from a reply the runner would reject; a payload required by one decision
 * only can't be said in a flat schema (the SDK refuses a top-level oneOf), so its description says it.
 */
/** The longest reason the runner accepts (every point's zod reply). */
export const REASON_MAX = 4000;

export function replySchema(decisions: readonly string[], payload: Record<string, unknown> | null, payloadHelp: string): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      decision: { type: "string", enum: [...decisions], description: "Your decision, one of these." },
      reason: { type: "string", minLength: 1, maxLength: REASON_MAX, description: "Why, in a few sentences, for the person who reads the run." },
      ...(payload ? { payload: { type: "object", properties: payload, description: payloadHelp } } : {}),
    },
    required: ["decision", "reason"],
  };
}
