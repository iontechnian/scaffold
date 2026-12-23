import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { OptionEditor } from "./OptionEditor";

const meta = {
  title: "Space settings/OptionEditor",
  component: OptionEditor,
  decorators: [(Story) => <div className="settings"><Story /></div>],
  args: { options: ["UI", "API", "Infra"], busy: false, onSave: fn(async () => true) },
} satisfies Meta<typeof OptionEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ThreeOptions: Story = {};

/** Adding an option saves the whole list with it at the end. */
export const AddOption: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("New option"), "Docs{Enter}");
    await expect(args.onSave).toHaveBeenCalledWith(["UI", "API", "Infra", "Docs"]);
  },
};

/** The server refuses (e.g. tasks still use the option): the editor goes back to the stored list. */
export const RemoveRefused: Story = {
  args: { onSave: fn(async () => false) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByTitle('Remove "API"'));
    await expect(await canvas.findByLabelText("Option 3")).toHaveValue("Infra");
  },
};

/** The last option can't be removed. */
export const OneOption: Story = { args: { options: ["Only"] } };
