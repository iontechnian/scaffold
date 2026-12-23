import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { overviewContent } from "../../../stories/fixtures";
import { DiffView } from "./DiffView";
import { diffLines } from "./line-diff";

const edited = overviewContent.replace("Nightly, kept for 30 days.", "Hourly, kept for 7 days; nightly, kept for 90.").replace("- **HTTP API**", "- **Worker**: sends the emails.\n- **HTTP API**");

const meta = {
  title: "Docs/Editor/DiffView",
  component: DiffView,
  args: { diff: diffLines(overviewContent, edited) },
} satisfies Meta<typeof DiffView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Lines removed and added, with unchanged stretches folded. */
export const Changes: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Hourly, kept for 7 days; nightly, kept for 90.")).toBeVisible();
  },
};

/** A long page with one change in the middle: the rest folds to counts. */
export const LongPage: Story = {
  args: { diff: diffLines(Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join("\n"), Array.from({ length: 40 }, (_, i) => (i === 19 ? "Line 20, edited" : `Line ${i + 1}`)).join("\n")) },
};

export const SameText: Story = {
  args: { diff: diffLines(overviewContent, overviewContent) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("The text is the same.")).toBeVisible();
  },
};
