import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { failedBlock, idsBlock } from "../../stories/fixtures";
import { clearTaskBlockCache } from "../../task-block-cache";
import { tasksFence } from "../../task-blocks";
import { TaskBlockStatus } from "./TaskBlockStatus";

/** The line under a tasks block while its YAML is edited in the live preview (DOCS-21). */
const meta = {
  title: "Docs/TaskBlockStatus",
  component: TaskBlockStatus,
  beforeEach: () => clearTaskBlockCache(),
  args: { source: tasksFence("ids: [WEB-12, WEB-3, WEB-404]") },
} satisfies Meta<typeof TaskBlockStatus>;
export default meta;
type Story = StoryObj<typeof meta>;

/** How many tasks it lists, and how many refs name none. */
export const Counted: Story = {
  parameters: { api: { resolveBlocks: () => ({ blocks: [idsBlock()] }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("2 tasks, 1 missing")).toBeVisible();
  },
};

/** The block's error, with its hint. */
export const Invalid: Story = {
  args: { source: tasksFence("space: NOPE") },
  parameters: { api: { resolveBlocks: () => ({ blocks: [failedBlock()] }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No space with key NOPE. Valid spaces: WEB, OPS.")).toBeVisible();
  },
};
