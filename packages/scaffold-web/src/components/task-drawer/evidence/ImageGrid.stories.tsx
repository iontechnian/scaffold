import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { imagesSection, pendingAsset } from "../../../stories/fixtures";
import { ImageGrid } from "./ImageGrid";

const meta = {
  title: "Task drawer/Evidence/ImageGrid",
  component: ImageGrid,
  args: { images: imagesSection.images, onOpen: fn() },
} satisfies Meta<typeof ImageGrid>;
export default meta;
type Story = StoryObj<typeof meta>;

/** As many columns as fit; clicking an image opens it. */
export const Grid: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Dark mode/ }));
    await expect(args.onOpen).toHaveBeenCalledWith(imagesSection.images[1]);
  },
};

/** One column, as on a before/after side, with an upload still pending. */
export const Single: Story = { args: { single: true, images: [...imagesSection.images, pendingAsset] } };
