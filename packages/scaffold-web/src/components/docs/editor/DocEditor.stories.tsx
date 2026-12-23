import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import type { DocPage } from "../../../api";
import { ApiError } from "../../../stories/api-stub";
import { docPage, overviewContent } from "../../../stories/fixtures";
import { DocEditor } from "./DocEditor";
import { dropDraft, openDraft } from "./drafts";

const base = docPage({ version: 3 });
const theirs = docPage({ version: 4, updated_by: "reviewer", content: overviewContent.replace("Nightly, kept for 30 days.", "Hourly, kept for 7 days.") });

/** A kept draft for the page, as if the person had typed before the story opened. */
const seedDraft = (change: (d: { title: string; content: string }) => Partial<{ title: string; content: string }>) => () => {
  const session = openDraft(base);
  session.update((d) => ({ ...d, ...change(d) }));
};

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
  beforeEach: () => dropDraft(base.id),
  decorators: [(Story) => <article className="doc-view editing"><Story /></article>],
  args: { latest: base, onSaved: fn(), onClose: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof DocEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The title, the markdown and its live preview, nothing changed yet. */
export const Editing: Story = {};

/** Saving sends the version the edit started from, then closes the editor. */
export const Save: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Page content (markdown)"), "\nRestores take about an hour.");
    await expect(canvas.getByText("Unsaved changes")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
    await expect(args.onSaved).toHaveBeenCalledWith(expect.objectContaining({ version: 4 }));
  },
};

/** Someone else saved first: the save is refused, their changes show, and loading theirs keeps the person's text beside it. */
export const Conflict: Story = {
  parameters: { api: { updateDoc: () => Promise.reject(new ApiError("Doc arch/overview is at version 4, not 3.", "Reload it and apply your edit again.", undefined, "CONFLICT")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Page content (markdown)"), "\nRestores take about an hour.");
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

/** An empty page: nothing to preview yet. (On narrow screens a Write/Preview switch replaces the side-by-side panes.) */
export const EmptyPage: Story = {
  args: { latest: docPage({ content: "" }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Nothing to preview yet.")).toBeVisible();
  },
};
