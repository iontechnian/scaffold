import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { docPage, overviewContent } from "../../../stories/fixtures";
import { ConflictPanel } from "./ConflictPanel";

const base = docPage({ version: 3 });
const theirs = docPage({ version: 4, updated_by: "reviewer", content: overviewContent.replace("Nightly, kept for 30 days.", "Hourly, kept for 7 days.") });

const meta = {
  title: "Docs/Editor/ConflictPanel",
  component: ConflictPanel,
  args: { base, latest: theirs, refused: true, onLoadTheirs: fn(), onClose: fn() },
} satisfies Meta<typeof ConflictPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A save was refused: what they changed, and Load their version (the person's text stays on screen). */
export const Refused: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.queryByRole("button", { name: "Not now" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Load their version" }));
    await expect(args.onLoadTheirs).toHaveBeenCalled();
  },
};

/** Their newer version was noticed while editing, before any save: it can wait. */
export const Noticed: Story = {
  args: { refused: false },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Not now" }));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

/** They renamed the page too. */
export const TitleChanged: Story = { args: { latest: { ...theirs, title: "Architecture overview" } } };
