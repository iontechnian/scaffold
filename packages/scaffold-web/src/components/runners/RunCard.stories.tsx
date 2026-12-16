import type { Meta, StoryObj } from "@storybook/react-vite";
import { activeRun, parkedRun, waitingRun } from "../../stories/fixtures";
import { RunCard } from "./RunCard";

const meta = {
  title: "Runners/RunCard",
  component: RunCard,
  args: { run: waitingRun },
  decorators: [(Story) => <ul className="run-list" style={{ maxWidth: 560 }}><Story /></ul>],
} satisfies Meta<typeof RunCard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Waiting for the person, with its stages, a decision, tokens and cost. */
export const Waiting: Story = {};
export const Active: Story = { args: { run: activeRun } };
export const Parked: Story = { args: { run: parkedRun } };
