import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent } from "storybook/test";
import { afterAsset, beforeAsset } from "../../../stories/fixtures";
import { CompareSlider } from "./CompareSlider";

const meta = {
  title: "Task drawer/Evidence/CompareSlider",
  component: CompareSlider,
  args: { before: beforeAsset, after: afterAsset },
  decorators: [(Story) => <div style={{ width: 560 }}><Story /></div>],
} satisfies Meta<typeof CompareSlider>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The before image left of the handle, the after image right of it; dragging moves the handle. */
export const Slider: Story = {
  play: async ({ canvas }) => {
    const slider = canvas.getByRole("slider", { name: "Before and after: drag to compare" });
    await expect(slider).toHaveAttribute("aria-valuetext", "50% before");
    // The range input is invisible (it keeps the browser's own dragging), so the story sets its value directly.
    fireEvent.change(slider, { target: { value: "25" } });
    await expect(slider).toHaveAttribute("aria-valuetext", "25% before");
    await expect(canvas.getByRole("img", { name: /^Before:/ })).toHaveStyle({ clipPath: "inset(0px 75% 0px 0px)" });
  },
};
