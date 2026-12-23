import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { collection, collections, sidebarDocs } from "../../stories/fixtures";
import { NoSpaceGroup } from "./NoSpaceGroup";

const meta = {
  title: "Sidebar/NoSpaceGroup",
  component: NoSpaceGroup,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><nav className="nav spaces"><Story /></nav></aside>],
  args: { collections: [collections[2]!, collection({ key: "drafts", name: "Drafts", space: "space://OLD" })], docs: sidebarDocs(fn) },
} satisfies Meta<typeof NoSpaceGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TwoCollections: Story = {};

/** Every collection has a space: nothing shows. */
export const Empty: Story = {
  args: { collections: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector(".no-space-group")).toBeNull();
  },
};
