import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { folder, releaseFolder, space } from "../stories/fixtures";
import { FolderFilter } from "./FolderFilter";

const meta = {
  title: "Tasks/FolderFilter",
  component: FolderFilter,
  args: { space: space({ folders: [releaseFolder, folder({ name: "Release 2", position: 1 })] }), listOpen: false, onChange: fn() },
} satisfies Meta<typeof FolderFilter>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Any folder; picking one filters the board to it. */
export const AnyFolder: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Folder" }), "Release 2");
    await expect(args.onChange).toHaveBeenCalledWith("fol_release_2");
  },
};

export const Filtered: Story = { args: { value: "fol_release_1" } };

/** A saved view's folder that's no longer in the space says so instead of looking unfiltered. */
export const MissingFolder: Story = { args: { value: "Release 0" } };

/** Hidden on a space without folders, and while a list is open. */
export const NoFolders: Story = { args: { space: space({ folders: [] }) } };
