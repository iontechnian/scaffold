import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { attachmentUploads } from "../../task-attachments/attachment-uploads";
import { asset, attachment, attachmentDTO, attachments, docSearchHits } from "../../stories/fixtures";
import { Attachments } from "./Attachments";

const meta = {
  title: "Task drawer/Attachments",
  component: Attachments,
  args: { subject: "task://tsk_2", attachments, onChanged: fn(), onError: fn() },
  parameters: {
    api: {
      asset: (id: string) => asset({ id, uri: `asset://${id}` }),
      searchDocs: (query: string) => ({ query, results: docSearchHits, more: false }),
      attach: ({ target, note }: { target: string; note?: string }) => attachmentDTO(attachment({ id: "att_new", uri: target, kind: "markdown", note: note ?? null })),
      detach: ({ target }: { target: string }) => attachmentDTO(attachments.find((a) => a.uri === target)!),
      reorderAttachments: () => attachments.map((a) => attachmentDTO(a)),
    },
  },
} satisfies Meta<typeof Attachments>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Docs and files, with a thumbnail for the screenshot, a note, and a doc that was deleted. */
export const Several: Story = {};

/** None yet: says where files can go. */
export const Empty: Story = { args: { attachments: [] } };

/** Before Docs is read: Upload and Attach doc are off. */
export const NotLoaded: Story = {
  args: { attachments: undefined, notLoadedText: "Loading attachments…" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Upload/ })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: /Attach doc/ })).toBeDisabled();
  },
};

/** Removing one detaches it through `api.detach`, then tells the drawer to reread. */
export const Remove: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove Authentication" }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

/** Attach doc opens the picker; picking a doc attaches it. */
export const AttachDoc: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Attach doc/ }));
    await userEvent.type(canvas.getByLabelText("Find a doc"), "outage");
    await userEvent.click(await canvas.findByRole("button", { name: /Sign-in outage/ }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

/** Clicking the screenshot opens it in the preview. */
export const Preview: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("link", { name: "Sign-in screen" }));
    await expect(await canvas.findByRole("dialog", { name: "Sign-in screen" })).toBeVisible();
  },
};

/** A file whose upload failed stays in the list until dismissed (seeded in the subject's tracker, which outlives the drawer). */
export const UploadFailed: Story = {
  args: { subject: "task://tsk_upload_failed", attachments: [] },
  beforeEach: () => {
    const tracker = attachmentUploads("task://tsk_upload_failed");
    tracker.fail("story-failed", "recording.mov", "The file is larger than the 5 MB limit. Compress it or attach a link instead.");
    return () => tracker.dismiss("story-failed");
  },
};
