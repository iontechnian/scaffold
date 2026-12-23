import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { textUrl } from "../../stories/fixtures";
import { TextPreview } from "./TextPreview";

// The content comes from data: URLs, so the preview's fetch never leaves the browser.
const meta = {
  title: "Docs/TextPreview",
  component: TextPreview,
  args: { url: textUrl("Deploy log\n\n12:00 build started\n12:03 build finished\n12:04 deployed to staging"), mediaType: "text/plain" },
} satisfies Meta<typeof TextPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PlainText: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/12:03 build finished/)).toBeVisible();
  },
};

/** JSON is shown indented. */
export const Json: Story = { args: { url: textUrl('{"name":"web","version":"1.4.0","scripts":{"build":"vite build"}}', "application/json"), mediaType: "application/json" } };

/** Markdown is rendered. */
export const MarkdownFile: Story = {
  args: { url: textUrl("# Release notes\n\n- Sign-in with a magic link\n- **Faster** uploads", "text/markdown"), mediaType: "text/markdown" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Release notes" })).toBeVisible();
  },
};

/** A file over 200,000 characters shows its start and says so. */
export const Long: Story = {
  args: { url: textUrl("log line\n".repeat(25_000)) },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Showing the first 200,000 characters.")).toBeVisible();
  },
};

/** A content URL that can't be read shows why. */
export const LoadError: Story = {
  name: "Error",
  args: { url: "blob:null/missing" },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector(".banner.error")).toBeVisible());
  },
};
