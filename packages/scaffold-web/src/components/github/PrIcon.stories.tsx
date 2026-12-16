import type { Meta, StoryObj } from "@storybook/react-vite";
import { PrIcon } from "./PrIcon";

const meta = {
  title: "GitHub/PrIcon",
  component: PrIcon,
  args: { state: "open", size: 24 },
  decorators: [(Story) => <span className="pr-open" style={{ color: "var(--pr)" }}>{Story()}</span>],
} satisfies Meta<typeof PrIcon>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};

/** Each state's glyph in its colour. */
export const EveryState: Story = {
  render: (args) => (
    <div style={{ display: "flex", gap: 16 }}>
      {(["draft", "open", "merged", "closed"] as const).map((s) => (
        <span key={s} className={`pr-${s}`} style={{ color: "var(--pr)" }} title={s}>
          <PrIcon state={s} size={args.size} />
        </span>
      ))}
    </div>
  ),
};
