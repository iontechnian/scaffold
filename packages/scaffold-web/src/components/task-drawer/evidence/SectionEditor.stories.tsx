import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { draftSections } from "../../../stories/fixtures";
import { SectionEditor } from "./SectionEditor";

const meta = {
  title: "Task drawer/Evidence/SectionEditor",
  component: SectionEditor,
  args: { section: draftSections.before_after, first: true, last: false, onChange: fn(), onCaption: fn(), onRemoveAsset: fn(), onFiles: fn(), onMove: fn(), onRemove: fn() },
} satisfies Meta<typeof SectionEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A before/after section with a screenshot on each side; the first can't move up. */
export const BeforeAfter: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("button", { name: "Move up" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Move down" }));
    await expect(args.onMove).toHaveBeenCalledWith(1);
  },
};

/** An images section with nothing uploaded yet. */
export const Images: Story = { args: { section: draftSections.images, first: false } };

/** A test run's fields; changing one hands back only that field. */
export const TestRun: Story = {
  args: { section: draftSections.test_run, first: false, last: true },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByDisplayValue("Passed"), "failed");
    await expect(args.onChange).toHaveBeenCalledWith({ passed: false });
  },
};

export const Note: Story = { args: { section: draftSections.note, first: false } };

/** A link section; removing it hands back the removal. */
export const Link: Story = {
  args: { section: draftSections.link, first: false, last: true },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove section" }));
    await expect(args.onRemove).toHaveBeenCalled();
  },
};
