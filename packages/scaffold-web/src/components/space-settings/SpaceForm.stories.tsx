import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { space } from "../../stories/fixtures";
import { SpaceForm } from "./SpaceForm";

const meta = {
  title: "Space settings/SpaceForm",
  component: SpaceForm,
  args: { space: space(), busy: false, onSave: fn(async () => true) },
} satisfies Meta<typeof SpaceForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Save stays off until the name or description changes; the key is fixed. */
export const Unchanged: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled();
  },
};

/** A renamed space saves its name and description. */
export const Rename: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const name = canvas.getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Marketing site");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(args.onSave).toHaveBeenCalledWith({ name: "Marketing site", description: space().description });
  },
};

export const NoDescription: Story = { args: { space: space({ description: null }) } };

export const Busy: Story = { args: { busy: true } };
