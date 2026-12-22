import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../../stories/api-stub";
import { collections, folder, space } from "../../stories/fixtures";
import { MoveCollectionDialog } from "./MoveCollectionDialog";

/** WEB (the collection's own space, not offered) and two others: OPS with a folder, DATA without. */
const spaces = [
  space(),
  space({ id: "spc_ops", key: "OPS", name: "Operations", folders: [folder({ name: "On-call", space: "OPS" })] }),
  space({ id: "spc_data", key: "DATA", name: "Data", folders: [] }),
];

const meta = {
  title: "Docs/MoveCollectionDialog",
  component: MoveCollectionDialog,
  parameters: { layout: "fullscreen", api: { updateCollection: (key: string) => collections.find((c) => c.key === key)! } },
  args: { collection: collections[0]!, spaces, onClose: fn(), onChanged: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof MoveCollectionDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Moving Architecture into OPS's On-call folder. */
export const IntoAFolder: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByLabelText("Folder"), "On-call");
    await userEvent.click(canvas.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
    await expect(args.onChanged).toHaveBeenCalled();
  },
};

/** A space without folders: the folder select is off. */
export const SpaceWithoutFolders: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText("Space"), "DATA");
    await expect(canvas.getByLabelText("Folder")).toBeDisabled();
  },
};

/** A collection in no space: every space is offered. */
export const FromNoSpace: Story = { args: { collection: collections[2]! } };

/** No other space to move it to. */
export const NoOtherSpace: Story = { args: { spaces: [space()] } };

/** The server refused: its message and hint show in the dialog, which stays open. */
export const Refused: Story = {
  parameters: { api: { updateCollection: () => Promise.reject(new ApiError("A collection with key arch already exists in OPS.", "Rename one of them first.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Move" }));
    await expect(await canvas.findByText("A collection with key arch already exists in OPS. Rename one of them first.")).toBeVisible();
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};
