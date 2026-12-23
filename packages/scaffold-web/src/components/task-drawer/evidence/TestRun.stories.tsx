import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { failedTestRunSection, pendingAsset, testRunSection } from "../../../stories/fixtures";
import { TestRun } from "./TestRun";

const meta = {
  title: "Task drawer/Evidence/TestRun",
  component: TestRun,
  args: { run: testRunSection },
} satisfies Meta<typeof TestRun>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A passing run with its output collapsed and the full log linked; the output opens. */
export const Passed: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText(/Output · 6 lines/));
    await expect(canvas.getByText(/42 passed \(42\)/)).toBeVisible();
  },
};

/** A failing run whose output was cut to its last 64 KB. */
export const Failed: Story = { args: { run: failedTestRunSection } };

/** The full log is still uploading. */
export const LogUploading: Story = { args: { run: { ...testRunSection, output_asset: pendingAsset } } };

/** Just the command and result. */
export const Bare: Story = { args: { run: { ...testRunSection, exit_code: null, summary: null, output: null, output_asset: null } } };
