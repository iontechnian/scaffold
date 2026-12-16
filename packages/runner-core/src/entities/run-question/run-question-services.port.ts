/**
 * What the open-questions listing reads from Tasker at call time (decisions.md D74), typed
 * structurally so runner-core never imports tasker-core: the route passes its request's merged
 * services. A task with its latest comments, for its status and the runner's `question`.
 */
export interface QuestionTaskerServices {
  tasks: {
    getTask(input: { task: string; comments: string; activity: false }): Promise<QuestionTaskSource>;
  };
}

/** The fields of Tasker's task detail the listing reads. */
export interface QuestionTaskSource {
  ref: string;
  title: string;
  status: string;
  status_category: string;
  comments: readonly { author: string; kind: string; body: string; created_at: string }[];
}
