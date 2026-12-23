import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { list, needsReview, releaseFolder, space } from "../../stories/fixtures";
import { WorkspaceDialogs } from "./WorkspaceDialogs";

const meta = {
  title: "Workspace/WorkspaceDialogs",
  component: WorkspaceDialogs,
  parameters: {
    layout: "fullscreen",
    api: {
      createSpace: (input: { name: string; key?: string }) => space({ name: input.name, key: input.key ?? "NEW" }),
      createList: (input: { space: string; name: string }) => list({ name: input.name, space: input.space }),
      createFolder: (spaceKey: string, input: { name: string }) => ({ ...releaseFolder, space: spaceKey, name: input.name }),
      updateFolder: (_space: string, _id: string, patch: { name?: string }) => ({ ...releaseFolder, ...patch }),
    },
  },
  args: {
    viewDialog: null,
    onCloseViewDialog: fn(),
    modal: null,
    onCloseModal: fn(),
    spaceKey: "WEB",
    filterSummary: () => "In Review, in WEB",
    saveView: fn(async () => {}),
    renameView: fn(async () => {}),
    deleteView: fn(async () => {}),
    navigate: fn(),
    refresh: fn(),
    onAuthRequired: fn(),
  },
} satisfies Meta<typeof WorkspaceDialogs>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing open: renders nothing. */
export const NothingOpen: Story = {};

export const SaveView: Story = { args: { viewDialog: { kind: "save" } } };
export const RenameView: Story = { args: { viewDialog: { kind: "rename", view: needsReview } } };
export const DeleteView: Story = { args: { viewDialog: { kind: "delete", view: needsReview } } };

/** A new space is created through `api.createSpace`, then opened. */
export const NewSpace: Story = {
  args: { modal: { kind: "space" } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Name"), "Mobile");
    await userEvent.type(canvas.getByLabelText("Key (task prefix, optional)"), "MOB");
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(args.navigate).toHaveBeenCalledWith({ view: "space", space: "MOB", list: undefined }));
  },
};

export const NewListInFolder: Story = { args: { modal: { kind: "list", space: "WEB", folder: { id: releaseFolder.id, name: releaseFolder.name } } } };
export const NewFolder: Story = { args: { modal: { kind: "folder", space: "WEB" } } };
export const RenameFolder: Story = { args: { modal: { kind: "rename-folder", folder: releaseFolder } } };
