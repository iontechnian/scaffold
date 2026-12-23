import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { collections, openArchitecture, releaseFolder, sidebarDocs } from "../../stories/fixtures";
import { CollectionRow } from "./CollectionRow";

const meta = {
  title: "Sidebar/CollectionRow",
  component: CollectionRow,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: { collection: collections[0]!, folders: [releaseFolder], docs: sidebarDocs(fn) },
} satisfies Meta<typeof CollectionRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Architecture" }));
    await expect(args.docs.open).toHaveBeenCalledWith(collections[0]);
  },
};

/** Open: its page tree below it, a doc in it shown. */
export const Open: Story = { args: { docs: openArchitecture(fn) } };

export const InFolder: Story = { args: { collection: collections[1]!, inFolder: true } };
