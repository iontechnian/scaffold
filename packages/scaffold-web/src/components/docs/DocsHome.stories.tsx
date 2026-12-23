import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { archivedCollectionList, collections } from "../../stories/fixtures";
import { DocsHome } from "./DocsHome";

const meta = {
  title: "Docs/DocsHome",
  component: DocsHome,
  parameters: { api: { collections: () => [...collections, ...archivedCollectionList] } },
  args: { collections, navigate: fn(), tick: 0, onChanged: fn(), onError: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof DocsHome>;
export default meta;
type Story = StoryObj<typeof meta>;

/** All docs: every collection with what it is for, and the archived ones behind a toggle. */
export const Collections: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Runbooks/ }));
    await expect(args.navigate).toHaveBeenCalledWith({ view: "docs", collection: "runbooks", doc: undefined, section: undefined, asset: undefined });
  },
};

export const NoCollections: Story = { args: { collections: [] } };

export const Loading: Story = { args: { collections: null } };
