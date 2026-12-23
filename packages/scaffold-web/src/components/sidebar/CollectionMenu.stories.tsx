import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { collections, releaseFolder, sidebarDocs } from "../../stories/fixtures";
import { CollectionMenu } from "./CollectionMenu";

const architecture = collections[0]!;
const runbooks = collections[1]!;
const notes = collections[2]!;

const meta = {
  title: "Sidebar/CollectionMenu",
  component: CollectionMenu,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260, minHeight: 220 }}><div className="nav-item list collection has-menu"><Story /></div></aside>],
  args: { collection: architecture, folders: [releaseFolder], docs: sidebarDocs(fn) },
} satisfies Meta<typeof CollectionMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

/** At its space's root: move into a folder, to another space or to No space. */
export const InSpace: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByLabelText("Actions for collection Architecture"));
    await userEvent.click(canvas.getByRole("menuitem", { name: "Move to Release 1" }));
    await expect(args.docs.moveCollection).toHaveBeenCalled();
  },
};

/** In a folder: Move out of it is offered. */
export const InFolder: Story = {
  args: { collection: runbooks },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByLabelText("Actions for collection Runbooks"));
    await expect(canvas.getByRole("menuitem", { name: "Move out of Release 1" })).toBeVisible();
  },
};

/** In no space: only rename, move to a space, and archive. */
export const NoSpace: Story = {
  args: { collection: notes, folders: [] },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByLabelText("Actions for collection Meeting notes"));
    await expect(canvas.getByRole("menuitem", { name: "Move to a space…" })).toBeVisible();
  },
};
