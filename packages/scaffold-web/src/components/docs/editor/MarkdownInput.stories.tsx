import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { pending } from "../../../stories/api-stub";
import { asset, docPage, uploadTickets } from "../../../stories/fixtures";
import { DraftSession } from "./drafts";
import { MarkdownInput } from "./MarkdownInput";

const screenshot = () => new File([new Uint8Array([137, 80, 78, 71])], "login-error.png", { type: "image/png" });

/** The editor is a lazy chunk; a cold Storybook can take a few seconds to serve it. */
const LOAD_MS = 15_000;

const meta = {
  title: "Docs/Editor/MarkdownInput",
  component: MarkdownInput,
  parameters: {
    api: {
      requestUploads: ({ files }: { files: { filename: string; media_type?: string }[] }) => uploadTickets(files[0]!.filename, files[0]!.media_type ?? "image/png"),
      putUpload: () => Promise.resolve(asset({ id: "ast_9", uri: "asset://ast_9", filename: "login-error.png", title: null, media_type: "image/png" })),
    },
  },
  // A fresh draft per story, so typing and uploads in one don't leak into the next.
  loaders: [() => ({ session: new DraftSession(docPage()) })],
  render: (args, { loaded }) => <MarkdownInput {...args} session={loaded.session as DraftSession} />,
  decorators: [(Story) => <div className="doc-editor"><div className="doc-editor-write"><Story /></div></div>],
  args: { session: new DraftSession(docPage()), onAuthRequired: fn() },
} satisfies Meta<typeof MarkdownInput>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The page's markdown in the live-preview editor, with the hint about pasting, dropping or adding files; typing writes to the draft. */
export const Editing: Story = {
  play: async ({ canvas, userEvent, loaded }) => {
    const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    await userEvent.click(input);
    await userEvent.keyboard("{Control>}{End}{/Control}{Enter}One more line.");
    await waitFor(() => expect((loaded.session as DraftSession).draft.content).toContain("One more line."));
  },
};

/** Types at the end of the page, then the draft changes from outside the editor. */
async function typeThenChange({ canvas, userEvent, loaded }: Parameters<NonNullable<Story["play"]>>[0], change: (s: DraftSession) => void) {
  const session = loaded.session as DraftSession;
  const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
  await userEvent.click(input);
  await userEvent.keyboard("{Control>}{End}{/Control} typed");
  await waitFor(() => expect(session.draft.content).toContain(" typed"));
  change(session);
  await userEvent.keyboard("{Control>}z{/Control}");
  return session;
}

/** Undo takes back the person's typing but never the text an upload put in (the placeholder doesn't come back). */
export const UndoKeepsUploadedLink: Story = {
  play: async (ctx) => {
    const session = await typeThenChange(ctx, (s) => s.update((d) => ({ ...d, content: `![shot](asset://ast_9)\n${d.content}` })));
    await waitFor(() => expect(session.draft.content).not.toContain(" typed"));
    await expect(session.draft.content.startsWith("![shot](asset://ast_9)\n")).toBe(true);
  },
};

/** After a new starting point (someone else's version loaded), undo can't go back past it to the old text. */
export const UndoStopsAtNewVersion: Story = {
  play: async (ctx) => {
    const theirs = docPage({ version: 4, content: "Their version." });
    const session = await typeThenChange(ctx, (s) => s.update(() => ({ title: theirs.title, content: "Their version.", base: theirs })));
    await expect(session.draft.content).toBe("Their version.");
  },
};

/** Source mode: the same text, every mark shown. */
export const Source: Story = { args: { mode: "source" } };

/** A file added with "add a file" goes in as a placeholder, then as its markdown once uploaded. */
export const AddFile: Story = {
  play: async ({ canvas, userEvent, loaded }) => {
    await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    await userEvent.upload(canvas.getByLabelText("add a file"), screenshot());
    await waitFor(() => expect((loaded.session as DraftSession).draft.content).toContain("](asset://ast_9)"));
  },
};

/** While the upload runs, its placeholder sits where the file went. */
export const Uploading: Story = {
  parameters: { api: { putUpload: () => pending() } },
  play: async ({ canvas, userEvent, loaded }) => {
    await canvas.findByRole("textbox", { name: "Page content (markdown)" }, { timeout: LOAD_MS });
    await userEvent.upload(canvas.getByLabelText("add a file"), screenshot());
    await waitFor(() => expect((loaded.session as DraftSession).draft.content).toContain("![Uploading"));
  },
};

/** An empty page shows the placeholder text. */
export const Empty: Story = { loaders: [() => ({ session: new DraftSession(docPage({ content: "" })) })] };
