import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { afterUrl, beforeUrl, draftAsset } from "../../../stories/fixtures";
import { AssetListEditor } from "./AssetListEditor";

const meta = {
  title: "Task drawer/Evidence/AssetListEditor",
  component: AssetListEditor,
  args: {
    label: "Images",
    assets: [draftAsset({ uri: "asset://ast_before", name: "before.svg", content_url: beforeUrl }), draftAsset({ uri: "asset://ast_after", name: "after.svg", content_url: afterUrl, caption: "Under the field" })],
    onFiles: fn(),
    onCaption: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof AssetListEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two uploaded screenshots with their captions; typing a caption or removing one reports its index. */
export const Uploaded: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Caption for before.svg"), "O");
    await expect(args.onCaption).toHaveBeenCalledWith(0, "O");
    await userEvent.click(canvas.getByRole("button", { name: "Remove after.svg" }));
    await expect(args.onRemove).toHaveBeenCalledWith(1);
  },
};

/** Nothing uploaded yet. */
export const Empty: Story = { args: { assets: [] } };

/** Files picked through the button are handed back. */
export const PickFiles: Story = {
  args: { assets: [] },
  play: async ({ canvasElement, userEvent, args }) => {
    const file = new File(["<svg/>"], "after.svg", { type: "image/svg+xml" });
    await userEvent.upload(canvasElement.querySelector<HTMLInputElement>('input[type="file"]')!, file);
    await expect(args.onFiles).toHaveBeenCalledWith([file]);
  },
};
