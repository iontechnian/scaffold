import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { BudgetMeter } from "./BudgetMeter";

const meta = { title: "Runners/BudgetMeter", component: BudgetMeter, args: { label: "Run", spent: 1.2, budget: 5 } } satisfies Meta<typeof BudgetMeter>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Well inside the budget. */
export const Inside: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Run $1.20 of $5.00")).toBeVisible();
    await expect(canvas.getByRole("meter", { name: "Run budget" })).toHaveAttribute("aria-valuenow", "1.2");
  },
};
/** At 80% or more: amber. */
export const Near: Story = { args: { spent: 4.3 } };
/** Reached: red; the runner parks the task here. */
export const Reached: Story = { args: { label: "Task", spent: 21.4, budget: 20 } };
/** The runner has no budget: the spend alone, no bar. */
export const NoBudget: Story = {
  args: { budget: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Run $1.20, no budget")).toBeVisible();
    await expect(canvas.queryByRole("meter")).toBeNull();
  },
};
