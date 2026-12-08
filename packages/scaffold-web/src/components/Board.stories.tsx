import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { actors, space, tasks } from "../stories/fixtures";
import { Board } from "./Board";

const meta = {
  title: "Tasks/Board",
  component: Board,
  parameters: { layout: "fullscreen" },
  args: { tasks, actors, onOpen: fn(), onMove: fn() },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Columns by status category, as on "All tasks" and "My tasks". */
export const ByCategory: Story = {};

/** A space board: one column per status of the space. */
export const SpaceBoard: Story = { args: { space: space() } };

export const Empty: Story = { args: { tasks: [] } };
