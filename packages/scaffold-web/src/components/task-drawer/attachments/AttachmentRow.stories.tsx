import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { attachments } from "../../../stories/fixtures";
import { AttachmentRow } from "./AttachmentRow";

const meta = {
  title: "Task drawer/Attachments/AttachmentRow",
  component: AttachmentRow,
  args: { attachment: attachments[0]!, previousId: undefined, nextId: "att_2", count: 3, onPreview: fn(), onRemove: fn(), onMove: fn() },
  decorators: [
    (Story) => (
      <ul className="attachment-list">
        <Story />
      </ul>
    ),
  ],
} satisfies Meta<typeof AttachmentRow>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A screenshot attached directly, with its thumbnail; clicking its name opens the preview. */
export const Image: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("link", { name: "Sign-in screen" }));
    await expect(args.onPreview).toHaveBeenCalledWith("ast_1");
  },
};

/** A markdown page with a note. */
export const DocWithNote: Story = { args: { attachment: attachments[1]!, previousId: "att_1", nextId: "att_3" } };

/** A file without a thumbnail, named by its link. */
export const File: Story = { args: { attachment: attachments[3]! } };

/** A doc that no longer exists. */
export const Missing: Story = { args: { attachment: attachments[4]! } };

/** The only attachment: no grip, since there's nothing to reorder. */
export const Single: Story = { args: { count: 1, nextId: undefined } };

/** Alt+↓ moves it below the next row; the remove button hands back the removal. */
export const MoveAndRemove: Story = {
  play: async ({ canvas, userEvent, args }) => {
    canvas.getByRole("link", { name: "Sign-in screen" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await expect(args.onMove).toHaveBeenCalledWith("att_1", "att_2");
    await userEvent.click(canvas.getByRole("button", { name: "Remove Sign-in screen" }));
    await expect(args.onRemove).toHaveBeenCalled();
  },
};
