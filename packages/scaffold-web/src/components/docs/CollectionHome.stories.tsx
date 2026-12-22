import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { docTree } from "../../stories/fixtures";
import { CollectionHome } from "./CollectionHome";

const meta = {
  title: "Docs/CollectionHome",
  component: CollectionHome,
  args: { tree: docTree(), navigate: fn() },
} satisfies Meta<typeof CollectionHome>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A collection's page: its description and its top-level pages. */
export const Collection: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Overview/ }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "docs", collection: "arch", doc: "overview", section: undefined, asset: undefined });
  },
};

export const NoPages: Story = { args: { tree: docTree({ docs: [] }) } };

export const Loading: Story = { args: { tree: null } };
