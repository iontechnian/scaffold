/**
 * The agent personas the built-in prompts run as (`plan_goal` as the planner, `review_task` as the
 * reviewer). Every user's agents run those prompts, so these ids are shared personas: `taskerModule`
 * declares them as `sharedPersonas`, and nobody can own them (decisions.md D48).
 */
export const BUILTIN_PERSONAS = {
  planner: { id: "planner", display_name: "Planner", description: "Breaks goals into tasks" },
  reviewer: { id: "reviewer", display_name: "Reviewer", description: "Reviews finished work" },
} as const;
