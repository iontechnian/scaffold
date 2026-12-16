// Task refs and branch names: `<REF>-<slug>` (docs/task-workflow.md).

const REF = /^[A-Z][A-Z0-9]*-\d+$/;

export const isRef = (ref) => REF.test(ref);

/** The title in lowercase, words joined by hyphens, whole words up to about 40 characters. */
export function slugify(title, max = 40) {
  const words = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  let slug = "";
  for (const w of words) {
    const next = slug ? `${slug}-${w}` : w;
    if (next.length > max && slug) break;
    slug = next.slice(0, max);
  }
  return slug;
}

export const branchName = (ref, title) => {
  const slug = slugify(title);
  return slug ? `${ref}-${slug}` : null;
};

/** Whether a branch belongs to this task: `RUN-2-x` does, `RUN-20-x` doesn't. */
export const isTaskBranch = (ref, branch) => branch.startsWith(`${ref}-`);
