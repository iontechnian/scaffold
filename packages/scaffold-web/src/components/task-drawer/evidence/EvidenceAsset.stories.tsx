import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { afterAsset, failedAsset, logAsset, missingAsset, pendingAsset, unknownAsset } from "../../../stories/fixtures";
import { EvidenceAsset } from "./EvidenceAsset";

const meta = {
  title: "Task drawer/Evidence/EvidenceAsset",
  component: EvidenceAsset,
  args: { asset: afterAsset, onOpen: fn() },
  decorators: [(Story) => <div style={{ width: 320 }}><Story /></div>],
} satisfies Meta<typeof EvidenceAsset>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A ready image with its caption; clicking it opens the lightbox. */
export const Image: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button"));
    await expect(args.onOpen).toHaveBeenCalled();
  },
};

/** A file that is neither image nor video links to its bytes. */
export const File: Story = { args: { asset: logAsset } };

/** Still uploading: a placeholder the next live read replaces. */
export const Pending: Story = { args: { asset: pendingAsset } };

/** The upload expired before the file was sent. */
export const Failed: Story = { args: { asset: failedAsset } };

/** The asset no longer exists. */
export const Missing: Story = { args: { asset: missingAsset } };

/** Docs isn't loaded, so only the link is known. */
export const Unknown: Story = { args: { asset: unknownAsset } };
