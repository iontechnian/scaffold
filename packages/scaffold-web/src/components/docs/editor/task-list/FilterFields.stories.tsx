import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { FilterFields } from "./FilterFields";

/** Insert task list's filter fields (DOCS-21): saved view, space, list, statuses, priorities, tags, assignee. */
const meta = {
  title: "Docs/Editor/TaskList/FilterFields",
  component: FilterFields,
  decorators: [(Story) => <form className="menu insert-diagram-form insert-task-list-form" style={{ position: "static", display: "flex" }}><Story /></form>],
  args: { spec: { kind: "filter", status: [], tags: [], priority: [], includeClosed: false }, onChange: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof FilterFields>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing picked: statuses are the categories, for any space. */
export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "In progress" })).toBeVisible();
  },
};

/** A space picked: its lists and its own statuses. */
export const InASpace: Story = {
  args: { spec: { kind: "filter", space: "WEB", status: ["In Progress"], tags: ["ui"], priority: ["high"], includeClosed: false } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("option", { name: "Frontend" })).toBeInTheDocument();
    await expect(canvas.getByRole("checkbox", { name: "In Progress" })).toBeChecked();
  },
};
