import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { usageSummary } from "../../stories/fixtures";
import { UsageOverview } from "./UsageOverview";

const meta = { title: "Runners/UsageOverview", component: UsageOverview, args: { usage: usageSummary(), onSelect: fn() } } satisfies Meta<typeof UsageOverview>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two runners, one with budgets, and the total over 5 hours and 7 days; a runner's name selects it. */
export const TwoRunners: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("row", { name: /Total/ })).toHaveTextContent("$51.85");
    await userEvent.click(canvas.getByRole("button", { name: "sandbox-2" }));
    await expect(args.onSelect).toHaveBeenCalledWith("sandbox-2");
  },
};
/** Nothing spent yet. */
export const NothingSpent: Story = { args: { usage: usageSummary({ runners: [], total: usageSummary().runners[1]!.usage }) } };
