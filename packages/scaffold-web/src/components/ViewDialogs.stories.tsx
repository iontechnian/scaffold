import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../stories/api-stub";
import { needsReview, view } from "../stories/fixtures";
import { DeleteViewDialog, RenameViewDialog, SaveViewDialog } from "./ViewDialogs";

// The file holds three dialogs: the meta is SaveViewDialog's, and Rename and Delete render their own with these callbacks.
const onRename = fn(async (_name: string) => {});
const onDelete = fn(async () => {});

const meta = {
  title: "Views/ViewDialogs",
  component: SaveViewDialog,
  args: { spaceKey: "WEB", summary: "status In Review", onClose: fn(), onAuthRequired: fn(), onSave: fn(async () => {}) },
} satisfies Meta<typeof SaveViewDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Save as, on a space board: the view can stay under the space or show under Views for all spaces. */
export const SaveView: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Name"), "Needs review");
    await userEvent.click(canvas.getByRole("radio", { name: /Views, for all spaces/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Save view" }));
    await waitFor(() => expect(args.onSave).toHaveBeenCalledWith("Needs review", undefined));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

/** Save as, off a space board (All tasks, My tasks): no scope to pick. */
export const SaveViewEverywhere: Story = { args: { spaceKey: undefined, summary: "assignee claude-code" } };

/** A failed save keeps the dialog open with the server's message. */
export const SaveFails: Story = {
  args: { onSave: fn(() => Promise.reject(new ApiError("A view named “Needs review” already exists in WEB.", "Pick another name."))) },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Name"), "Needs review");
    await userEvent.click(canvas.getByRole("button", { name: "Save view" }));
    await expect(await canvas.findByText(/already exists in WEB/)).toBeVisible();
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

/** Rename is enabled once the name differs from the view's. */
export const RenameView: Story = {
  render: (args) => <RenameViewDialog view={needsReview} onClose={args.onClose} onAuthRequired={args.onAuthRequired} onRename={onRename} />,
  play: async ({ canvas, userEvent }) => {
    const rename = canvas.getByRole("button", { name: "Rename" });
    await expect(rename).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Name"), " (WEB)");
    await expect(rename).toBeEnabled();
    await userEvent.click(rename);
    await waitFor(() => expect(onRename).toHaveBeenCalledWith("Needs review (WEB)"));
  },
};

/** Delete asks first, naming the view's space. */
export const DeleteView: Story = {
  render: (args) => <DeleteViewDialog view={needsReview} onClose={args.onClose} onAuthRequired={args.onAuthRequired} onDelete={onDelete} />,
};

/** Deleting an instance-wide view names no space. */
export const DeleteInstanceView: Story = {
  render: (args) => <DeleteViewDialog view={view({ name: "Mine, urgent", space: null })} onClose={args.onClose} onAuthRequired={args.onAuthRequired} onDelete={onDelete} />,
};
