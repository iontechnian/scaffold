import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { defaultFilters } from "../filters";
import { overview, space } from "../stories/fixtures";
import { FilterBar } from "./FilterBar";

const meta = {
  title: "Tasks/FilterBar",
  component: FilterBar,
  args: {
    filters: defaultFilters(),
    overview: overview(),
    mine: false,
    knownTags: ["design", "tests", "infra"],
    modified: false,
    onChange: fn(),
    onSave: fn(),
    onUpdate: fn(),
    onClear: fn(),
  },
} satisfies Meta<typeof FilterBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** On a space board: statuses come from the space and its folders can be picked. */
export const OnASpace: Story = { args: { space: space() } };

export const Filtered: Story = {
  args: { filters: { ...defaultFilters(), assignee: "claude-code", priority: ["urgent", "high"], tags: ["tests"], ready: true } },
};

export const MyTasks: Story = { args: { mine: true } };
