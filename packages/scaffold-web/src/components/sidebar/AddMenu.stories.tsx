import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { AddMenu } from "./AddMenu";

const meta = {
  title: "Sidebar/AddMenu",
  component: AddMenu,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260, minHeight: 180 }}><div className="nav-item space open"><Story /></div></aside>],
  args: {
    title: "Add to Website",
    items: [
      { label: "New list", icon: "list", onClick: fn() },
      { label: "New collection", icon: "book", onClick: fn() },
      { label: "New folder", icon: "folder", onClick: fn() },
    ],
  },
} satisfies Meta<typeof AddMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** Opened: picking an item runs it and closes the menu. */
export const Open: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByLabelText("Add to Website"));
    await userEvent.click(canvas.getByRole("menuitem", { name: "New collection" }));
    await expect(args.items[1]!.onClick).toHaveBeenCalled();
  },
};
