import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { collections, docPage, space } from "../../stories/fixtures";
import { DocsDialogs } from "./DocsDialogs";

const meta = {
  title: "Docs/DocsDialogs",
  component: DocsDialogs,
  parameters: {
    layout: "fullscreen",
    api: {
      createCollection: (input: { key: string; name: string }) => ({ ...collections[0]!, key: input.key, name: input.name, uri: `doc://${input.key}/` }),
      createDoc: (collection: string, input: { title: string; kind?: string }) => docPage({ collection, slug: "system-overview", title: input.title, kind: input.kind ?? "markdown" }),
      updateCollection: (key: string) => collections.find((c) => c.key === key)!,
    },
  },
  args: { modal: { kind: "collection" }, onClose: fn(), navigate: fn(), onChanged: fn(), spaces: [space()], onAuthRequired: fn(), onDocRemoved: fn() },
} satisfies Meta<typeof DocsDialogs>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A new collection in no space: the key follows the name, and the link it gives shows as you type. */
export const NewCollection: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Name"), "Design Notes");
    await expect(canvas.getByText("Links will read doc://design-notes/page.")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(args.navigate).toHaveBeenCalledWith({ view: "docs", collection: "design-notes", doc: undefined, section: undefined, asset: undefined }));
  },
};

/** From a folder's + in the sidebar. */
export const NewCollectionInFolder: Story = { args: { modal: { kind: "collection", space: "WEB", folder: { id: "fol_release_1", name: "Release 1" } } } };

/** A new page under another one, with optional markdown. */
export const NewPage: Story = {
  args: { modal: { kind: "page", collection: "arch", parent: { id: "doc_overview", title: "Overview" } } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Title"), "Deploys");
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

/** A new, empty diagram at the top of a collection. */
export const NewDiagram: Story = { args: { modal: { kind: "page", docKind: "diagram", collection: "arch" } } };

export const RenameCollection: Story = { args: { modal: { kind: "rename-collection", collection: collections[0]! } } };

export const MoveCollection: Story = {
  args: { modal: { kind: "move-collection", collection: collections[2]! } },
};
