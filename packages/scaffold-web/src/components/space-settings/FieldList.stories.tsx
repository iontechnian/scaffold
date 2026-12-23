import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { storyApply } from "../../stories/apply";
import { field, space } from "../../stories/fixtures";
import { FieldList } from "./FieldList";

const archived = field({ name: "Legacy", type: "text", archived: true, position: 2 });

const meta = {
  title: "Space settings/FieldList",
  component: FieldList,
  decorators: [(Story) => <div className="settings"><Story /></div>],
  args: { spaceKey: "WEB", tick: 0, busy: false, apply: storyApply(), onError: fn() },
  parameters: {
    api: {
      listFields: (_space: string, withArchived?: boolean) => (withArchived ? [...space().fields, archived] : space().fields),
      createField: (_space: string, input: { name: string; type: "text" | "number" | "select" | "date" }) => field({ ...input, position: 2 }),
      updateField: (_space: string, id: string, patch: object) => ({ ...space().fields.find((f) => f.id === id)!, ...patch }),
    },
  },
} satisfies Meta<typeof FieldList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** WEB's two active fields. */
export const Default: Story = {};

/** "Show archived fields" loads them too, with Restore. */
export const ShowArchived: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByLabelText("Show archived fields"));
    await expect(await canvas.findByRole("button", { name: "Restore" })).toBeVisible();
  },
};

/** A new field is added at the end of the list. */
export const AddField: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByPlaceholderText("New field name"), "Due week");
    await userEvent.selectOptions(canvas.getByLabelText("Type for new field"), "date");
    await userEvent.click(canvas.getByRole("button", { name: "Add field" }));
    await expect(await canvas.findByDisplayValue("Due week")).toBeVisible();
  },
};

export const NoFields: Story = { parameters: { api: { listFields: () => [] } } };
