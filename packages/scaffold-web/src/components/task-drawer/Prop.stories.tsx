import type { Meta, StoryObj } from "@storybook/react-vite";
import { Prop } from "./Prop";

const meta = {
  title: "Task drawer/Prop",
  component: Prop,
  args: { label: "Due", children: "Dec 20" },
  // A Prop is a <dt>/<dd> pair, so it renders inside the drawer's property list.
  decorators: [
    (Story) => (
      <dl className="props">
        <Story />
      </dl>
    ),
  ],
} satisfies Meta<typeof Prop>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Text: Story = {};

/** The value can be any control, such as a select. */
export const WithControl: Story = {
  args: {
    label: "Priority",
    children: (
      <select className="inline-input" aria-label="Priority" defaultValue="high">
        <option value="low">low</option>
        <option value="high">high</option>
      </select>
    ),
  },
};
