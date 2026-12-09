import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ApiError, type GitHubConnectionDTO } from "../../api";
import type { SpaceRepoClient, SpaceRepoDTO } from "../../api/space-repos";
import { githubConnection, notConnected, noSpaceRepo, spaceRepo } from "../../stories/fixtures";
import { SpaceRepoSection } from "./SpaceRepoSection";

/** A client without a server: reads `initial`, sets any repo but `acme/missing` (refused as GitHub would), and clears. */
function stubClient(initial: SpaceRepoDTO, connection: GitHubConnectionDTO = githubConnection()): SpaceRepoClient {
  return {
    spaceRepo: async () => initial,
    setSpaceRepo: async (space, repo) => {
      if (repo === "acme/missing") {
        throw new ApiError(
          "GitHub has no repository acme/missing that the connection's token can see.",
          "Check the spelling (owner/name as on GitHub). If the repository is private, give the token read access to it (a fine-grained token: add it under Repository access), or reconnect GitHub with a token that has it.",
          undefined,
          "VALIDATION",
        );
      }
      return spaceRepo({ space, repo, url: `https://github.com/${repo}`, set_at: new Date().toISOString() });
    },
    clearSpaceRepo: async (space) => ({ ...noSpaceRepo, space, cleared: initial.repo }),
    githubConnection: async () => connection,
  };
}

const meta = {
  title: "GitHub/SpaceRepoSection",
  component: SpaceRepoSection,
  args: { spaceKey: "WEB", tick: 0, admin: true, onChanged: fn(), onAuthRequired: fn(), client: stubClient(spaceRepo()) },
  decorators: [(Story) => <div className="settings">{Story()}</div>],
} satisfies Meta<typeof SpaceRepoSection>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An admin's view of a space with a repo: Change and Clear. */
export const Set: Story = {};
/** No repo yet: an admin sets one (try `acme/missing` for GitHub's refusal and its hint). */
export const NotSet: Story = { args: { client: stubClient(noSpaceRepo) } };
/** The instance isn't connected: a note linking to the connection settings, and no form. */
export const NotConnected: Story = { args: { client: stubClient(noSpaceRepo, notConnected) } };
/** A repo kept while GitHub is disconnected: it can be cleared but not changed. */
export const SetButNotConnected: Story = { args: { client: stubClient(spaceRepo(), notConnected) } };
/** Members see the repo read-only. */
export const Member: Story = { args: { admin: false } };
export const MemberNotSet: Story = { args: { admin: false, client: stubClient(noSpaceRepo, notConnected) } };
