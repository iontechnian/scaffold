import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ChipEditor } from "./ChipEditor";

const meta = {
  title: "Task drawer/ChipEditor",
  component: ChipEditor,
  args: { items: ["design", "tests"], suggestions: ["design", "tests", "infra", "docs"], placeholder: "Add tag", onAdd: fn(), onRemove: fn() },
} satisfies Meta<typeof ChipEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Tags: Story = {};
export const Empty: Story = { args: { items: [] } };
