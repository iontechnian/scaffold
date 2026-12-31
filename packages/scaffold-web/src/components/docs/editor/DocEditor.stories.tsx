import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import type { DocPage } from "../../../api";
import { ApiError } from "../../../stories/api-stub";
import { asset, docPage, mermaidFence, mermaidFlowchart, docsWithDiagrams, failedBlock, filterBlock, overviewContent, ownedDiagramPage, pageWithDiagrams } from "../../../stories/fixtures";
import { clearTaskBlockCache } from "../../../task-block-cache";
import { DocEditor } from "./DocEditor";
import { dropDraft, openDraft } from "./drafts";

const base = docPage({ version: 3 });
const theirs = docPage({ version: 4, updated_by: "reviewer", content: overviewContent.replace("Nightly, kept for 30 days.", "Hourly, kept for 7 days.") });

/** A kept draft for the page, as if the person had typed before the story opened. */
const seedDraft = (change: (d: { title: string; content: string }) => Partial<{ title: string; content: string }>) => () => {
  const session = openDraft(base);
  session.update((d) => ({ ...d, ...change(d) }));
};

/** The editor is a lazy chunk; a cold Storybook can take a few seconds to serve it. */
const LOAD_MS = 15_000;

const meta = {
  title: "Docs/Editor/DocEditor",
  component: DocEditor,
  parameters: {
    layout: "fullscreen",
    api: {
      updateDoc: (_id: string, patch: Partial<DocPage>) => ({ ...base, ...patch, version: base.version + 1 }),
      doc: () => theirs,
    },
  },
  // Drafts are kept per doc while the app is open: each story starts from none, or from the one it seeds.
  beforeEach: () => {
    dropDraft(base.id);
    clearTaskBlockCache();
  },
  decorators: [(Story) => <article className="doc-view editing"><Story /></article>],
  args: { latest: base, onSaved: fn(), onClose: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof DocEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Types at the end of the page in the (lazily loaded) editor. */
async function typeAtEnd({ canvas, userEvent }: Parameters<NonNullable<Story["play"]>>[0], text: string) {
  const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
  await userEvent.click(input);
  await userEvent.keyboard(`{Control>}{End}{/Control}${text.replace(/\n/g, "{Enter}")}`);
}


/** A page with headings, a list, tasks, a link, an image and a table. */
const livePage = docPage({
  version: 3,
  content: `# Release checklist

Steps for **every** release, see [the sign-in work](task://WEB-2).

## Before

- Run the *full* check
- [x] Changelog written
- [ ] Screenshots updated

![Sign-in screen](asset://ast_1)

| Step | Owner |
| --- | --- |
| Tag | release bot |

\`\`\`sh
npm run build
\`\`\`
`,
});

/** Live preview, nothing changed yet: the markdown renders in place, its syntax hidden off the cursor's line. */
export const Editing: Story = {
  args: { latest: livePage },
  parameters: { api: { assets: () => ({ assets: [asset()] }) } },
  beforeEach: () => dropDraft(livePage.id),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS })).toBeVisible();
    await expect(await canvas.findByRole("img", { name: "Sign-in screen" })).toBeVisible();
    await expect(canvas.getAllByRole("checkbox")).toHaveLength(2);
  },
};

/** Clicking a task's checkbox ticks it in the markdown. */
export const TickTask: Story = {
  ...Editing,
  play: async ({ canvas, userEvent }) => {
    const box = (await canvas.findAllByRole("checkbox", { name: "Open task" }, { timeout: LOAD_MS }))[0]!;
    await userEvent.click(box);
    await waitFor(() => expect(openDraft(livePage).draft.content).toContain("- [x] Screenshots updated"));
    await expect(canvas.getByText("Unsaved changes")).toBeVisible();
  },
};

/** Source mode: the plain markdown, every mark shown. */
export const SourceMode: Story = {
  ...Editing,
  play: async ({ canvas, userEvent }) => {
    const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    await userEvent.click(canvas.getByRole("tab", { name: "Source" }));
    await waitFor(() => expect(input.textContent).toContain("[the sign-in work](task://WEB-2)"));
    await expect(canvas.queryAllByRole("checkbox")).toHaveLength(0);
  },
};

/** Saving sends the version the edit started from, then closes the editor. */
export const Save: Story = {
  play: async (ctx) => {
    const { canvas, userEvent, args } = ctx;
    await typeAtEnd(ctx, "\nRestores take about an hour.");
    await expect(canvas.getByText("Unsaved changes")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
    await expect(args.onSaved).toHaveBeenCalledWith(expect.objectContaining({ version: 4 }));
  },
};

/** Ctrl+S in the editor saves, as the Save button does. */
export const KeyboardSave: Story = {
  play: async (ctx) => {
    await typeAtEnd(ctx, " Restores take about an hour.");
    await ctx.userEvent.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(ctx.args.onSaved).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("Restores take about an hour.") })));
  },
};

/** Someone else saved first: the save is refused, their changes show, and loading theirs keeps the person's text beside it. */
export const Conflict: Story = {
  parameters: { api: { updateDoc: () => Promise.reject(new ApiError("Doc arch/overview is at version 4, not 3.", "Reload it and apply your edit again.", undefined, "CONFLICT")) } },
  play: async (ctx) => {
    const { canvas, userEvent } = ctx;
    await typeAtEnd(ctx, "\nRestores take about an hour.");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByText("Not saved: this page changed while you were editing")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Load their version" }));
    await expect((canvas.getByLabelText("Your unsaved text") as HTMLTextAreaElement).value).toContain("Restores take about an hour.");
  },
};

/** A newer version arrived (the live reload) while the person had unsaved text: a warning, with their changes a click away. */
export const NewerVersion: Story = {
  beforeEach: seedDraft((d) => ({ content: `${d.content}\nRestores take about an hour.\n` })),
  args: { latest: theirs },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/reviewer saved a newer version of this page/)).toBeVisible();
  },
};

/** Without a title the page can't be saved. */
export const NoTitle: Story = {
  beforeEach: seedDraft(() => ({ title: "" })),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
  },
};

/** An upload that failed is listed with why; its placeholder goes away. */
export const UploadFailed: Story = {
  parameters: { api: { requestUploads: () => Promise.reject(new ApiError("The file is larger than 50 MB.", "Compress it or split it.")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.upload(canvas.getByLabelText("add a file"), new File(["x"], "recording.mp4", { type: "video/mp4" }));
    await expect(await canvas.findByText(/The file is larger than 50 MB/)).toBeVisible();
  },
};

/** An empty page: the editor's placeholder, and nothing to read yet in Reading. */
export const EmptyPage: Story = {
  args: { latest: docPage({ content: "" }) },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("Write the page here.", {}, { timeout: LOAD_MS })).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: "Reading" }));
    await expect(canvas.getByText("Nothing to read yet.")).toBeVisible();
  },
};

/** A page with a diagram section: drawn in the live preview with "Edit diagram", and its unused diagram listed under the editor (DOCS-20). */
export const WithDiagrams: Story = {
  args: { latest: pageWithDiagrams() },
  parameters: { api: { doc: docsWithDiagrams() } },
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByRole("button", { name: "Edit diagram" }, { timeout: LOAD_MS }))[0]).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "Unused diagrams" })).toBeVisible();
  },
};

/** Insert diagram: a new diagram the page owns, its embed put in at the cursor as its own paragraph. */
export const InsertADiagram: Story = {
  args: { latest: docPage({ content: "Intro.\n\nMore text." }) },
  parameters: {
    api: {
      doc: docsWithDiagrams(),
      createPageDiagram: () => ({ ...ownedDiagramPage(), embed: "![Token flow](doc://arch/doc_tokenflow)", embedded: false, page: "doc://arch/overview", page_version: 3 }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    await userEvent.click(input);
    await userEvent.keyboard("{Control>}{Home}{/Control}");
    await userEvent.click(canvas.getByText("Insert diagram"));
    await userEvent.type(canvas.getByLabelText("Title"), "Token flow");
    await userEvent.click(canvas.getByRole("button", { name: "Insert" }));
    // The cursor is just after it, so its markdown shows (the diagram is drawn once the cursor leaves).
    await waitFor(() => expect(input).toHaveTextContent("Intro.![Token flow](doc://arch/doc_tokenflow)More text."));
    await expect(canvas.getByText("Unsaved changes")).toBeVisible();
  },
};

const taskListPage = docPage({ version: 3, content: "## Open work\n\nWhat the web team has on.\n\n```tasks\nid: ui-work\ntitle: UI work\nspace: WEB\ntags: [ui]\n```\n\nMore notes below." });

/** A tasks block in the live preview, off the cursor: drawn as its live list, as reading the page shows it (DOCS-21). */
export const WithTaskList: Story = {
  args: { latest: taskListPage },
  parameters: { api: { resolveBlocks: (blocks: { source: string }[]) => ({ blocks: blocks.map(() => filterBlock()) }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: "WEB-12" }, { timeout: LOAD_MS })).toBeVisible();
    await expect(canvas.getByText("4 tasks")).toBeVisible();
  },
};

/** The cursor in the block: its YAML to edit, with the status line under it, here the server's error and hint. */
export const EditingTaskList: Story = {
  args: { latest: taskListPage },
  parameters: { api: { resolveBlocks: (blocks: { source: string }[]) => ({ blocks: blocks.map(() => failedBlock()) }) } },
  play: async ({ canvas, userEvent }) => {
    const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    await userEvent.click(input);
    await userEvent.click(await canvas.findByText("Tasks", { selector: ".task-block-title" }, { timeout: LOAD_MS }));
    const status = await canvas.findByRole("status", {}, { timeout: LOAD_MS });
    await waitFor(() => expect(status).toHaveTextContent("No space with key NOPE. Valid spaces: WEB, OPS."));
    await expect(input).toHaveTextContent("space: WEB");
  },
};

const mermaidPage = docPage({ version: 3, content: `## The pieces\n\nHow the server is reached.\n\n${mermaidFence(mermaidFlowchart)}\n\nMore notes below.` });

/** A mermaid block in the live preview, off the cursor: drawn as its diagram, as reading the page shows it (DOCS-22). */
export const WithMermaid: Story = {
  args: { latest: mermaidPage },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector(".cm-md-widget .mermaid-diagram svg")).not.toBeNull(), { timeout: LOAD_MS });
  },
};

/** A click on the diagram puts the cursor in the block: its source to edit, with the live diagram under it. */
export const EditingMermaid: Story = {
  args: { latest: mermaidPage },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    let diagram: Element | null = null;
    await waitFor(() => expect((diagram = canvasElement.querySelector(".cm-md-widget .mermaid-diagram"))).not.toBeNull(), { timeout: LOAD_MS });
    await userEvent.click(diagram!);
    await waitFor(() => expect(canvasElement.querySelector(".cm-mermaid-preview .mermaid-diagram svg")).not.toBeNull(), { timeout: LOAD_MS });
    await expect(input).toHaveTextContent("Agent -->|update_doc| Server");
  },
};
