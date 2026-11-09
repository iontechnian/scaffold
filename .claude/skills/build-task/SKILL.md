---
name: build-task
description: Build one scaffold-tasker task in its own git worktree with the Developer agent, then open a pull request and move the task to review. Run it again after reviewing the PR to act on the feedback and update the same PR.
argument-hint: "[task ref, e.g. TASKER-15]"
disable-model-invocation: true
context: fork
agent: developer
---

Build this task, following `docs/task-workflow.md`: $ARGUMENTS

If no task is given above, stop and say that a build needs a task ref such as TASKER-15.
