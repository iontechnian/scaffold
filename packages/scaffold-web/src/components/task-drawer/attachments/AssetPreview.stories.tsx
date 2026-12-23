import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, pending } from "../../../stories/api-stub";
import { asset } from "../../../stories/fixtures";
import { AssetPreview } from "./AssetPreview";

const meta = {
  title: "Task drawer/Attachments/AssetPreview",
  component: AssetPreview,
  args: { id: "ast_1", onClose: fn() },
  parameters: { layout: "fullscreen", api: { asset: (id: string) => asset({ id, uri: `asset://${id}` }) } },
} satisfies Meta<typeof AssetPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An attached screenshot over the drawer, in Docs' viewer; Esc closes it. */
export const Image: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(await canvas.findByRole("dialog", { name: "Sign-in screen" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
  },
};

export const Loading: Story = { parameters: { api: { asset: () => pending() } } };

/** A file that can't be read shows the error with its hint. */
export const NotFound: Story = {
  args: { id: "ast_404" },
  parameters: { api: { asset: () => Promise.reject(new ApiError("Asset ast_404 not found.", "It may have been deleted; remove the attachment.")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Asset ast_404 not found/)).toBeVisible();
  },
};
