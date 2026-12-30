import { activityApi } from "./activity";
import { assetApi } from "./assets";
import { attachmentApi } from "./attachments";
import { blockApi } from "./blocks";
import { checklistApi } from "./checklists";
import { cliLoginApi } from "./cli-logins";
import { collectionApi } from "./collections";
import { commentApi } from "./comments";
import { dependencyApi } from "./dependencies";
import { diagramApi } from "./diagrams";
import { docApi } from "./docs";
import { docSearchApi } from "./doc-search";
import { evidenceApi } from "./evidence";
import { fieldApi } from "./fields";
import { folderApi } from "./folders";
import { githubApi } from "./github";
import { linkApi } from "./links";
import { listApi } from "./lists";
import { overviewApi } from "./overview";
import { playbookApi } from "./playbooks";
import { processSettingApi } from "./process-settings";
import { pullRequestApi } from "./pull-requests";
import { runApi } from "./runs";
import { runnerApi } from "./runners";
import { sessionApi } from "./session";
import { spaceApi } from "./spaces";
import { spaceRepoApi } from "./space-repos";
import { statusApi } from "./statuses";
import { taskApi } from "./tasks";
import { tokenApi } from "./tokens";
import { uploadApi } from "./uploads";
import { userApi } from "./users";
import { viewApi } from "./views";

export { ApiError, AuthRequired, forgetStoredToken, RateLimited } from "./client";
export type { CollectionChanges } from "./collections";
export { putUpload } from "./uploads";
export type * from "./types";

/** The REST client: one module per entity, combined here (one line each). */
export const api = {
  ...overviewApi,
  ...taskApi,
  ...commentApi,
  ...dependencyApi,
  ...activityApi,
  ...spaceApi,
  ...statusApi,
  ...listApi,
  ...folderApi,
  ...viewApi,
  ...checklistApi,
  ...fieldApi,
  ...collectionApi,
  ...docApi,
  ...blockApi,
  ...assetApi,
  ...uploadApi,
  ...attachmentApi,
  ...docSearchApi,
  ...evidenceApi,
  ...processSettingApi,
  ...playbookApi,
  ...tokenApi,
  ...cliLoginApi,
  ...sessionApi,
  ...userApi,
  ...linkApi,
  ...diagramApi,
  ...githubApi,
  ...spaceRepoApi,
  ...pullRequestApi,
  ...runnerApi,
  ...runApi,
};
