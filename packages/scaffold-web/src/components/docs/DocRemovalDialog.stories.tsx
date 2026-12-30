import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { docNodesWithArchived, docPage, docTree } from "../../stories/fixtures";
import { DocRemovalDialog } from "./DocRemovalDialog";

const target = (slug: string, title: string, kind = "markdown") => ({ id: `doc_${slug}`, title, kind, collection: "arch" });

const meta = {
  title: "Docs/DocRemovalDialog",
  component: DocRemovalDialog,
  parameters: {
    layout: "fullscreen",
    api: {
      // The dialog counts from the whole tree, archived docs included.
      docTree: () => docTree({ docs: docNodesWithArchived }),
      updateDoc: (id: string) => docPage({ id, archived: true }),
      deleteDoc: (id: string) => ({
        deleted: { id, uri: "doc://arch/legacy-api", stable_uri: `doc://arch/${id}`, kind: "markdown", title: "Legacy API" },
        descendants: [{ id: "doc_v1-endpoints", uri: "doc://arch/v1-endpoints", stable_uri: "doc://arch/doc_v1-endpoints", kind: "markdown", title: "v1 endpoints" }],
      }),
    },
  },
  args: { mode: "archive", doc: target("overview", "Overview"), onClose: fn(), onDone: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof DocRemovalDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Archiving a page with two under it: the dialog says they go with it. */
export const ArchiveWithChildren: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(await canvas.findByText("2 pages")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(args.onDone).toHaveBeenCalledWith(expect.objectContaining({ mode: "archive", collection: "arch" })));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

/** Archiving a diagram with nothing under it. */
export const ArchiveDiagram: Story = {
  args: { doc: target("system-overview", "System overview", "diagram") },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/The diagram is hidden from the tree/)).toBeVisible();
  },
};

/** Deleting an archived page for good, with the page under it. */
export const DeletePermanently: Story = {
  args: { mode: "delete", doc: target("legacy-api", "Legacy API") },
  play: async ({ canvas, userEvent, args }) => {
    await expect(await canvas.findByText("1 page")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(args.onDone).toHaveBeenCalledWith(expect.objectContaining({ mode: "delete", deleted: expect.objectContaining({ descendants: [expect.objectContaining({ id: "doc_v1-endpoints" })] }) })));
  },
};

/** A refused delete shows the server's message and hint, and the dialog stays open. */
export const DeleteRefused: Story = {
  args: { mode: "delete", doc: target("legacy-api", "Legacy API") },
  parameters: { api: { deleteDoc: () => Promise.reject(new ApiError("Deleting a doc needs the admin role.", "Ask an admin to delete it.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Delete permanently" }));
    await expect(await canvas.findByText(/Ask an admin to delete it/)).toBeVisible();
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

/** While the tree is read, the button waits. */
export const Counting: Story = {
  parameters: { api: { docTree: () => pending() } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Archive" })).toBeDisabled();
  },
};
