import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { asset, textUrl } from "../../stories/fixtures";
import { AssetView } from "./AssetView";

const meta = {
  title: "Docs/AssetView",
  component: AssetView,
  args: { asset: asset() },
} satisfies Meta<typeof AssetView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An image, inline, with its name, type, size and dimensions under it. */
export const Image: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Sign-in screen" })).toBeVisible();
    await expect(canvas.getByText("sign-in.svg · image/svg+xml · 47.1 KB · 640×360")).toBeVisible();
  },
};

/** Smaller, as in a task's attachments. */
export const Compact: Story = { args: { compact: true } };

/** A text file is previewed as text. */
export const Text: Story = {
  args: { asset: asset({ filename: "deploy.log", title: null, media_type: "text/plain", size_bytes: 812, width: null, height: null, content_url: textUrl("12:00 build started\n12:03 build finished") }) },
};

/** A type with no viewer gets a download button. */
export const Download: Story = {
  args: { asset: asset({ filename: "export.zip", title: null, media_type: "application/zip", size_bytes: 3_400_000, width: null, height: null, content_url: "#export.zip" }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /Download export.zip/ })).toBeVisible();
  },
};

/** Its upload hasn't finished yet. */
export const Pending: Story = { args: { asset: asset({ status: "pending", size_bytes: null, sha256: null }) } };

/** Its upload expired before the file was sent. */
export const Failed: Story = { args: { asset: asset({ status: "failed", size_bytes: null, sha256: null }) } };
