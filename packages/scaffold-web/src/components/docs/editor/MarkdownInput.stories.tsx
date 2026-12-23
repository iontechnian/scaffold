import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { pending } from "../../../stories/api-stub";
import { asset, docPage, uploadTickets } from "../../../stories/fixtures";
import { DraftSession } from "./drafts";
import { MarkdownInput } from "./MarkdownInput";

const screenshot = () => new File([new Uint8Array([137, 80, 78, 71])], "login-error.png", { type: "image/png" });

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

/** The page's markdown, with the hint about pasting, dropping or adding files. */
export const Editing: Story = {
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByLabelText("Page content (markdown)");
    await userEvent.type(input, "\nOne more line.");
    await expect((input as HTMLTextAreaElement).value).toContain("One more line.");
  },
};

/** A file added with "add a file" goes in as a placeholder, then as its markdown once uploaded. */
export const AddFile: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.upload(canvas.getByLabelText("add a file"), screenshot());
    await waitFor(() => expect((canvas.getByLabelText("Page content (markdown)") as HTMLTextAreaElement).value).toContain("](asset://ast_9)"));
  },
};

/** While the upload runs, its placeholder sits where the file went. */
export const Uploading: Story = {
  parameters: { api: { putUpload: () => pending() } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.upload(canvas.getByLabelText("add a file"), screenshot());
    await waitFor(() => expect((canvas.getByLabelText("Page content (markdown)") as HTMLTextAreaElement).value).toContain("![Uploading"));
  },
};

/** An empty page shows the placeholder text. */
export const Empty: Story = { loaders: [() => ({ session: new DraftSession(docPage({ content: "" })) })] };
