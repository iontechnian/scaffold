import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { overviewContent } from "../../../stories/fixtures";
import { KeptText } from "./KeptText";

const meta = {
  title: "Docs/Editor/KeptText",
  component: KeptText,
  args: { title: "Overview (my edits)", content: `${overviewContent}\n### Restores\n\nAsk on-call; they take about an hour.\n`, onDismiss: fn() },
} satisfies Meta<typeof KeptText>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The person's text from before they loaded someone else's version, to copy back in. */
export const Kept: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByLabelText("Your unsaved text")).toHaveValue(args.content);
    await userEvent.click(canvas.getByRole("button", { name: "Done" }));
    await expect(args.onDismiss).toHaveBeenCalled();
  },
};

/** Their title was cleared. */
export const Untitled: Story = { args: { title: "" } };
