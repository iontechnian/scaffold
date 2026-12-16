import type { Meta, StoryObj } from "@storybook/react-vite";
import { PrStateBadge } from "./PrStateBadge";

const meta = {
  title: "GitHub/PrStateBadge",
  component: PrStateBadge,
  args: { state: "open" },
} satisfies Meta<typeof PrStateBadge>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const Draft: Story = { args: { state: "draft" } };
export const Merged: Story = { args: { state: "merged" } };
export const Closed: Story = { args: { state: "closed" } };

/** The four side by side. */
export const EveryState: Story = {
  render: () => (
    <div style={{ display: "flex", gap: 8 }}>
      {(["draft", "open", "merged", "closed"] as const).map((s) => (
        <PrStateBadge key={s} state={s} />
      ))}
    </div>
  ),
};
