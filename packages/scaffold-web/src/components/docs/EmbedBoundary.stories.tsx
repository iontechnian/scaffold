import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { EmbedBoundary } from "./EmbedBoundary";

/** Stands in for an embed whose drawing throws (or whose lazy chunk fails to load). */
function Broken(): never {
  throw new Error("The diagram's chunk couldn't be loaded.");
}

const meta = {
  title: "Docs/EmbedBoundary",
  component: EmbedBoundary,
  args: { uri: "doc://arch/system-overview", caption: "The system", children: <p>The embedded diagram draws here.</p> },
} satisfies Meta<typeof EmbedBoundary>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The embed draws: the boundary shows it as it is. */
export const Drawn: Story = {};

/** The embed failed: its plain link, captioned, takes its place. */
export const Failed: Story = {
  args: { children: <Broken /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "The system" })).toHaveAttribute("data-link", "doc://arch/system-overview");
  },
};

/** A failed embed without a caption shows its link. */
export const FailedWithoutCaption: Story = { args: { caption: "", children: <Broken /> } };
