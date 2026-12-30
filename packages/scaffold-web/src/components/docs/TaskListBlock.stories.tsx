import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { blockView, failedBlock, filterBlock, idsBlock } from "../../stories/fixtures";
import { tasksFence } from "../../task-blocks";
import { TaskListBlock } from "./TaskListBlock";

/** A tasks block drawn on a page (DOCS-21): title, count, Open as a list, and the tasks; rows open the drawer. */
const meta = {
  title: "Docs/TaskListBlock",
  component: TaskListBlock,
  decorators: [(Story) => <div className="md doc-md" style={{ maxWidth: 760, padding: 16 }}><Story /></div>],
  args: { view: blockView(filterBlock()), source: tasksFence("id: ui-work\ntitle: UI work\nspace: WEB\ntags: [ui]") },
} satisfies Meta<typeof TaskListBlock>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A filter block: its tasks with status, assignees and priority, and "Open as a list" to the same filter on the board. */
export const Filter: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("4 tasks")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Open as a list" })).toHaveAttribute("href", expect.stringContaining("space=WEB"));
    await expect(canvas.getByRole("link", { name: "WEB-12" })).toHaveAttribute("href", expect.stringContaining("task=WEB-12"));
  },
};

/** More tasks match than the block's limit lists. */
export const Truncated: Story = { args: { view: blockView(filterBlock({ total: 31 })) } };

/** Picked tasks: an archived one is marked, a ref that names no task is listed under the table; no "Open as a list". */
export const PickedWithMissing: Story = {
  args: { view: blockView(idsBlock()), source: tasksFence("id: picked\nids: [WEB-12, WEB-3, WEB-404]") },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Not found: WEB-404")).toBeVisible();
    await expect(canvas.getByText("archived")).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "Open as a list" })).toBeNull();
  },
};

/** The filter fails on the server: its error and hint in place, above what was written. */
export const FilterError: Story = {
  args: { view: blockView(failedBlock()), source: tasksFence("space: NOPE") },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("No space with key NOPE. Valid spaces: WEB, OPS.");
  },
};

/** Nothing matches. */
export const Empty: Story = { args: { view: blockView(filterBlock({ total: 0, tasks: [] })) } };

/** The first read is on the way. */
export const Loading: Story = { args: { view: null } };
