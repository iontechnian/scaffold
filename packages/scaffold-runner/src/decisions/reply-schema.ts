/**
 * The JSON schema a decision agent's answer must match (runner.md §6: `{ decision, reason, payload }`),
 * for the SDK's structured output. Flat on purpose: the decision is an enum and the payload an
 * object whose fields each decision documents; the runner's zod schema then checks that the payload
 * fits the decision.
 */
export function replySchema(decisions: readonly string[], payload: Record<string, unknown> | null, payloadHelp: string): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      decision: { type: "string", enum: [...decisions], description: "Your decision, one of these." },
      reason: { type: "string", description: "Why, in a few sentences, for the person who reads the run." },
      ...(payload ? { payload: { type: "object", properties: payload, description: payloadHelp } } : {}),
    },
    required: ["decision", "reason"],
  };
}
