import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { afterAsset, beforeAfterSection, beforeAsset, evidenceAsset, pendingAsset } from "../../../stories/fixtures";
import { BeforeAfter } from "./BeforeAfter";

const meta = {
  title: "Task drawer/Evidence/BeforeAfter",
  component: BeforeAfter,
  args: { before: [beforeAsset], after: [afterAsset], caption: beforeAfterSection.caption, onOpen: fn() },
} satisfies Meta<typeof BeforeAfter>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two same-size images: side by side, with the slider offered. */
export const SideBySide: Story = {};

/** The slider over both images. */
export const Slider: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Slider" }));
    await expect(canvas.getByRole("slider", { name: "Before and after: drag to compare" })).toBeInTheDocument();
    await expect(canvas.queryByText("Before", { selector: ".evidence-side-head" })).toBeNull();
  },
};

/** Several images on a side, or one still uploading: side by side only. */
export const NotComparable: Story = {
  args: { after: [afterAsset, evidenceAsset({ asset: "asset://ast_4", caption: "Mobile" }), pendingAsset], caption: null },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Slider" })).toBeNull();
  },
};
