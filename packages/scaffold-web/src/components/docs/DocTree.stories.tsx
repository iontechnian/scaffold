import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { docNodes } from "../../stories/fixtures";
import { DocTree } from "./DocTree";

const meta = {
  title: "Docs/DocTree",
  component: DocTree,
  // In the app it sits in the sidebar, under its collection's row.
  decorators: [(Story) => <aside className="sidebar"><nav className="nav" aria-label="Docs"><Story /></nav></aside>],
  args: { tree: docNodes, active: undefined, onOpen: fn(), onNewChild: fn(), onMove: fn() },
} satisfies Meta<typeof DocTree>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A collection's pages: a page with two under it, a diagram and a file. Click to open; drag to reorder or nest. */
export const Tree: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Storage" }));
    await expect(args.onOpen).toHaveBeenCalledWith(expect.objectContaining({ slug: "storage" }));
    await userEvent.click(canvas.getByRole("button", { name: "New diagram inside Overview" }));
    await expect(args.onNewChild).toHaveBeenCalledWith(expect.objectContaining({ slug: "overview" }), "diagram");
  },
};

/** The open doc is highlighted. */
export const Active: Story = { args: { active: "auth" } };

/** A page with children folded away. */
export const Collapsed: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getAllByRole("button", { name: "Collapse" })[0]!);
    await expect(canvas.queryByRole("button", { name: "Storage" })).not.toBeInTheDocument();
  },
};

export const Empty: Story = { args: { tree: [] } };
