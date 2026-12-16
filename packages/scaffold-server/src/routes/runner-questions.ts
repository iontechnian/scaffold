import type { App } from "../env.js";

/**
 * A runner's open questions (RUN-7, docs/suite/runner.md §4 and §7): the runs it parked that are
 * still their task's latest attempt, while the task waits in review, each with the task's latest
 * `question` comment; read through the request's own Tasker services. For the runner page.
 */
export function registerRunnerQuestionRoutes(app: App) {
  app.get("/api/runners/:runner/questions", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.runQuestions.list(svc.services, c.req.param("runner")));
  });
}
