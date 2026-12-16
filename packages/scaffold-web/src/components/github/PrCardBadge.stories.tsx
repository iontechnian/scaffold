import type { Meta, StoryObj } from "@storybook/react-vite";
import { prSummaries } from "../../stories/fixtures";
import { PrCardBadge } from "./PrCardBadge";

const meta = {
  title: "GitHub/PrCardBadge",
  component: PrCardBadge,
  args: { summary: prSummaries.open },
} satisfies Meta<typeof PrCardBadge>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An open PR, checks passing: the icon alone. */
export const Open: Story = {};
/** A draft with checks running: the pending dot. */
export const Draft: Story = { args: { summary: prSummaries.draft } };
export const Merged: Story = { args: { summary: prSummaries.merged } };
export const Closed: Story = { args: { summary: prSummaries.closed } };
/** Several PRs, the most active one's checks failing: the count and a red dot. */
export const SeveralFailing: Story = { args: { summary: { count: 3, state: "open", checks: "failing" } } };

/** Every state as it sits among a card's chips. */
export const OnACard: Story = {
  render: () => (
    <div className="card-meta" style={{ display: "flex", gap: 6 }}>
      {Object.values(prSummaries).map((s) => (
        <PrCardBadge key={s.state} summary={s} />
      ))}
      <PrCardBadge summary={{ count: 2, state: "open", checks: "failing" }} />
    </div>
  ),
};
