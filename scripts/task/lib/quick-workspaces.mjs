// Which workspaces `check --quick` tests: the ones holding a file the branch changes. The runner
// runs the full check after a build agent's quick one (decisions.md D91), so this only has to catch
// the agent's own mistakes early, cheaply.

/**
 * The workspaces (paths such as `packages/runner-core`, from the root package.json) that contain one
 * of `paths` (repo-relative, `/`-separated), in the workspaces' order. `paths` null (the changes
 * couldn't be read) means every workspace.
 */
export function quickWorkspaces(workspaces, paths) {
  if (paths === null) return [...workspaces];
  const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const changed = paths.map(norm);
  return workspaces.filter((ws) => {
    const dir = `${norm(ws)}/`;
    return changed.some((p) => p.startsWith(dir));
  });
}
