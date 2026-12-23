import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { asset } from "../../stories/fixtures";
import { AssetPage } from "./AssetPage";

const meta = {
  title: "Docs/AssetPage",
  component: AssetPage,
  parameters: { api: { asset: (id: string) => asset({ id, uri: `asset://${id}` }) } },
  args: { id: "ast_1", tick: 0, onAuthRequired: fn() },
} satisfies Meta<typeof AssetPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A file opened from an `asset://` link: its title, link, who added it and the viewer. */
export const Asset: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Sign-in screen" })).toBeVisible();
    await expect(canvas.getByText("asset://ast_1")).toBeVisible();
  },
};

export const Loading: Story = { parameters: { api: { asset: () => pending() } } };

/** An asset that can't be read shows the error with its hint. */
export const NotFound: Story = {
  args: { id: "ast_404" },
  parameters: { api: { asset: () => Promise.reject(new ApiError("Asset ast_404 not found.", "Check the link, or ask whoever shared it.")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Asset ast_404 not found. Check the link, or ask whoever shared it.")).toBeVisible();
  },
};
