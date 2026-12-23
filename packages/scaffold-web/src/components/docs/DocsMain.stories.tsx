import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import type { Route } from "../../route";
import { archivedCollectionList, asset, collections, docPage, docTree } from "../../stories/fixtures";
import { DocsMain } from "./DocsMain";
import { dropDraft } from "./editor/drafts";

const route: Route = { view: "docs", mode: "board", filters: defaultFilters() };

const meta = {
  title: "Docs/DocsMain",
  component: DocsMain,
  parameters: {
    layout: "fullscreen",
    api: { collections: () => [...collections, ...archivedCollectionList], doc: () => docPage(), asset: (id: string) => asset({ id }) },
  },
  // DocEditor's stories leave drafts for the overview; without one, the Doc story shows the page, not the editor.
  beforeEach: () => dropDraft("doc_overview"),
  decorators: [(Story) => <main className="main"><Story /></main>],
  args: { collections, tree: null, route, navigate: fn(), replaceRoute: fn(), tick: 0, onAuthRequired: fn(), onNewCollection: fn(), onChanged: fn(), onError: fn() },
} satisfies Meta<typeof DocsMain>;
export default meta;
type Story = StoryObj<typeof meta>;

/** All docs, with New collection in the header. */
export const AllDocs: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New collection" }));
    await expect(args.onNewCollection).toHaveBeenCalled();
  },
};

/** A collection's page. */
export const Collection: Story = { args: { route: { ...route, collection: "arch" }, tree: docTree() } };

/** A doc: the header links back to its collection. */
export const Doc: Story = {
  args: { route: { ...route, collection: "arch", doc: "overview" } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Architecture" }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "docs", collection: "arch", doc: undefined, section: undefined, asset: undefined });
  },
};

/** A file opened from an `asset://` link. */
export const Asset: Story = { args: { route: { ...route, asset: "ast_1" } } };

export const Loading: Story = { args: { collections: null } };
