import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import type { Route } from "../../route";
import { ApiError, pending } from "../../stories/api-stub";
import { asset, diagramEdits, diagramPage, docPage, docsWithDiagrams, fileDocPage, storyDocActions, systemDiagram } from "../../stories/fixtures";
import { dropDraft } from "./editor/drafts";
import { DocView } from "./DocView";

const route = (doc: string, section?: string): Route => ({ view: "docs", mode: "board", filters: defaultFilters(), collection: "arch", doc, section });

const edits = diagramEdits(systemDiagram);

const meta = {
  title: "Docs/DocView",
  component: DocView,
  parameters: { api: { doc: () => docPage() } },
  // The editor keeps a draft per doc while the app is open; each story starts without one.
  beforeEach: () => {
    dropDraft("doc_overview");
    edits.reset();
  },
  decorators: [(Story) => <div className="doc-scroll"><Story /></div>],
  args: { route: route("overview"), replaceRoute: fn(), tick: 0, onAuthRequired: fn(), actions: storyDocActions(fn) },
} satisfies Meta<typeof DocView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A markdown page: its title, link, last change and the rendered page. */
export const MarkdownDoc: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
    await expect(canvas.getByText("doc://arch/overview")).toBeVisible();
  },
};

/** Edit swaps in the editor. */
export const Edit: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Edit" }));
    await expect(canvas.getByLabelText("Page title")).toHaveValue("Overview");
  },
};

/** Opened by id: once read, the route is corrected to the collection and slug. */
export const OpenedById: Story = {
  args: { route: { ...route("doc_overview"), collection: undefined } },
  play: async ({ canvas, args }) => {
    await canvas.findByRole("heading", { name: "Overview", level: 1 });
    await expect(args.replaceRoute).toHaveBeenCalledWith({ collection: "arch", doc: "overview" });
  },
};

export const EmptyPage: Story = { parameters: { api: { doc: () => docPage({ content: "", outline: [] }) } } };

/** Archive in the header asks first (the workspace's dialog). */
export const ArchiveButton: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Archive" }));
    await expect(args.actions!.archive).toHaveBeenCalledWith({ id: "doc_overview", title: "Overview", kind: "markdown", collection: "arch" });
  },
};

/** An archived doc: its badge, Restore, and for an admin Delete permanently. */
export const Archived: Story = {
  parameters: { api: { doc: () => docPage({ archived: true }) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore" }));
    await expect(args.actions!.restore).toHaveBeenCalledWith(expect.objectContaining({ id: "doc_overview" }));
    await userEvent.click(canvas.getByRole("button", { name: "Delete permanently" }));
    await expect(args.actions!.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "doc_overview" }));
  },
};

/** A member sees Restore on an archived doc, but no Delete permanently. */
export const ArchivedForMember: Story = {
  args: { actions: storyDocActions(fn, false) },
  parameters: { api: { doc: () => docPage({ archived: true }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Restore" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Delete permanently" })).not.toBeInTheDocument();
  },
};

/** An archived diagram offers the same. */
export const ArchivedDiagram: Story = {
  args: { route: route("system-overview") },
  parameters: { api: { doc: () => diagramPage({ archived: true, document: null, content_problem: "Not drawn in this story." }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Delete permanently" })).toBeVisible();
  },
};

/** A file doc, in the asset viewer. */
export const FileDoc: Story = { args: { route: route("sign-in-screenshot") }, parameters: { api: { doc: () => fileDocPage() } } };

/** A file doc whose asset is gone. */
export const MissingAsset: Story = { args: { route: route("sign-in-screenshot") }, parameters: { api: { doc: () => fileDocPage({ asset: null }) } } };

/** A file doc still uploading. */
export const UploadingFile: Story = { args: { route: route("sign-in-screenshot") }, parameters: { api: { doc: () => fileDocPage({ asset: asset({ status: "pending" }) }) } } };

/** A diagram doc on its canvas (loaded lazily); Edit makes it editable in place. */
export const DiagramDoc: Story = {
  args: { route: route("system-overview") },
  // Its saves go through `api.applyDiagramOps`, applied in memory, so edits stay after they save.
  parameters: { api: { doc: () => diagramPage(), applyDiagramOps: edits.applyDiagramOps } },
  decorators: [(Story) => <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}><Story /></div>],
};

/** A diagram doc that can't be read. */
export const BrokenDiagram: Story = {
  args: { route: route("system-overview") },
  parameters: { api: { doc: () => diagramPage({ document: null, content_problem: "Line 3: unknown node kind \"cloud\"." }) } },
};

/** A kind the web app has no viewer for. */
export const UnknownKind: Story = { args: { route: route("schema") }, parameters: { api: { doc: () => docPage({ slug: "schema", title: "Schema", kind: "openapi", viewer: "unknown" }) } } };

export const Loading: Story = { parameters: { api: { doc: () => pending() } } };

export const NotFound: Story = {
  args: { route: route("missing") },
  parameters: { api: { doc: () => Promise.reject(new ApiError("Doc arch/missing not found.", "Check the link; list_docs shows the collection's pages.")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Doc arch\/missing not found\./)).toBeVisible();
  },
};

/** A page with a diagram section and an unused diagram under it (DOCS-20). */
export const PageWithDiagrams: Story = {
  parameters: { api: { doc: docsWithDiagrams() } },
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByRole("button", { name: "Edit diagram" }, { timeout: 5000 }))[0]).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "Unused diagrams" })).toBeVisible();
  },
};

/** A deep link into the page's diagram (`block=doc_tokenflow:node=db`): scrolled to it, the node selected. */
export const DiagramDeepLink: Story = {
  parameters: { api: { doc: docsWithDiagrams() } },
  args: { route: route("overview", "block=doc_tokenflow:node=db") },
};

/** An owned diagram's own link opens its page at it, carrying the #node= along. */
export const OwnedDiagramOpensItsPage: Story = {
  parameters: { api: { doc: docsWithDiagrams() } },
  args: { route: route("overview-token-flow", "node=api") },
  play: async ({ args }) => {
    await expect(args.replaceRoute).toHaveBeenCalledWith({ collection: "arch", doc: "overview", section: "block=doc_tokenflow:node=api" });
  },
};
