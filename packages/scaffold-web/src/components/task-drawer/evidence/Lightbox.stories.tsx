import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn } from "storybook/test";
import { recordImages } from "../../../task-evidence/evidence-assets";
import { evidenceRecord, imagesSection } from "../../../stories/fixtures";
import { Lightbox } from "./Lightbox";

const items = recordImages(evidenceRecord({ sections: [...evidenceRecord().sections, imagesSection] }));

const meta = {
  title: "Task drawer/Evidence/Lightbox",
  component: Lightbox,
  args: { items, index: 0, onIndex: fn(), onClose: fn() },
  parameters: { layout: "fullscreen" },
  // Keeps the index it is handed back, as EvidenceCard does.
  render: function Render(args) {
    const [index, setIndex] = useState(args.index);
    return (
      <Lightbox
        {...args}
        index={index}
        onIndex={(i) => {
          args.onIndex(i);
          setIndex(i);
        }}
      />
    );
  },
} satisfies Meta<typeof Lightbox>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The record's first image; the arrow keys step through them (wrapping), Esc closes. */
export const Step: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("dialog", { name: "Image 1 of 4" })).toBeVisible();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(canvas.getByRole("dialog", { name: "Image 4 of 4" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
  },
};

/** A single image has no previous and next buttons. */
export const Single: Story = { args: { items: items.slice(0, 1) } };
