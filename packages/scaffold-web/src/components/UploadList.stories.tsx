import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { UploadList } from "./UploadList";

const meta = {
  title: "Uploads/UploadList",
  component: UploadList,
  args: {
    uploads: [
      { key: "u1", name: "screenshot-before.png", loaded: 0, total: 482_000, state: "requesting" },
      { key: "u2", name: "screenshot-after.png", loaded: 301_000, total: 512_000, state: "uploading" },
      { key: "u3", name: "test-run.log", loaded: 0, total: 9_000_000, state: "failed", error: "The file is larger than the 5 MB limit. Compress it or attach a link instead." },
    ],
    onDismiss: fn(),
  },
} satisfies Meta<typeof UploadList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One upload starting, one under way and one that failed; dismissing the failed one hands its key back. */
export const InFlightAndFailed: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss test-run.log" }));
    await expect(args.onDismiss).toHaveBeenCalledWith("u3");
  },
};

/** Nothing renders without uploads. */
export const None: Story = { args: { uploads: [] } };
