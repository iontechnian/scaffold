import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { NewField } from "./NewField";

const meta = {
  title: "Space settings/NewField",
  component: NewField,
  decorators: [(Story) => <div className="settings"><Story /></div>],
  args: { busy: false, onAdd: fn(async () => true) },
} satisfies Meta<typeof NewField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

/** A select field needs at least one option, one per line. */
export const SelectField: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByPlaceholderText("New field name"), "Risk");
    await userEvent.selectOptions(canvas.getByLabelText("Type for new field"), "select");
    await expect(canvas.getByRole("button", { name: "Add field" })).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Options for new field"), "Low{Enter}High");
    await userEvent.click(canvas.getByRole("button", { name: "Add field" }));
    await expect(args.onAdd).toHaveBeenCalledWith({ name: "Risk", type: "select", options: ["Low", "High"] });
  },
};

export const Busy: Story = { args: { busy: true } };
