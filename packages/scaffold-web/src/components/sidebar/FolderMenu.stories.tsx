import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { releaseFolder, storyFolderActions } from "../../stories/fixtures";
import { FolderMenu } from "./FolderMenu";

const meta = {
  title: "Sidebar/FolderMenu",
  component: FolderMenu,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260, minHeight: 140 }}><div className="nav-item folder open"><Story /></div></aside>],
  args: { folder: releaseFolder, actions: storyFolderActions(fn) },
} satisfies Meta<typeof FolderMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** Rename and Archive; archived folders come back from the space's Archived view. */
export const Open: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByLabelText("Folder actions for Release 1"));
    await userEvent.click(canvas.getByRole("menuitem", { name: "Archive" }));
    await expect(args.actions.archive).toHaveBeenCalledWith(releaseFolder);
  },
};
