import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { actors, space, tasks } from "../stories/fixtures";
import { ListView } from "./ListView";

const meta = {
  title: "Tasks/ListView",
  component: ListView,
  args: { tasks, actors, onOpen: fn() },
} satisfies Meta<typeof ListView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ByCategory: Story = {};

/** A space's list: its statuses, with a column per custom field. */
export const SpaceWithFields: Story = { args: { space: space() } };

export const Empty: Story = { args: { tasks: [] } };
