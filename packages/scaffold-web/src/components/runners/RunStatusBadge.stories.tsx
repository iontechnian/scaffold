import type { Meta, StoryObj } from "@storybook/react-vite";
import { RunStatusBadge } from "./RunStatusBadge";

const meta = { title: "Runners/RunStatusBadge", component: RunStatusBadge, args: { status: "active" } } satisfies Meta<typeof RunStatusBadge>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Active: Story = {};
export const Waiting: Story = { args: { status: "waiting" } };
/** Every status side by side. */
export const EveryStatus: Story = {
  render: () => (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {(["active", "waiting", "merged", "closed", "parked", "failed"] as const).map((s) => (
        <RunStatusBadge key={s} status={s} />
      ))}
    </div>
  ),
};
