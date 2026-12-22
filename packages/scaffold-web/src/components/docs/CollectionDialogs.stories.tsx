import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import type { CollectionChanges } from "../../stories/api-stub";
import { collections, space } from "../../stories/fixtures";
import { CollectionDialogs } from "./CollectionDialogs";

const arch = collections[0]!;

const meta = {
  title: "Docs/CollectionDialogs",
  component: CollectionDialogs,
  parameters: { layout: "fullscreen", api: { updateCollection: (_key: string, changes: CollectionChanges) => ({ ...arch, ...(changes.name ? { name: changes.name } : {}) }) } },
  args: { modal: { kind: "rename-collection", collection: arch }, spaces: [space(), space({ id: "spc_ops", key: "OPS", name: "Operations", folders: [] })], onClose: fn(), onChanged: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof CollectionDialogs>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Renaming a collection: the key and its links stay the same. */
export const Rename: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const name = canvas.getByLabelText(/Name/);
    await userEvent.clear(name);
    await userEvent.type(name, "System architecture");
    await userEvent.click(canvas.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

/** Moving it to another space (MoveCollectionDialog has its own stories). */
export const Move: Story = { args: { modal: { kind: "move-collection", collection: arch } } };
