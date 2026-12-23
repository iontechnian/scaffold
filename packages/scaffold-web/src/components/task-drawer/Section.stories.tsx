import type { Meta, StoryObj } from "@storybook/react-vite";
import { Section } from "./Section";

const meta = {
  title: "Task drawer/Section",
  component: Section,
  args: { title: "Description", children: <p>Let people sign in with a link sent by email.</p> },
} satisfies Meta<typeof Section>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A titled block of the drawer. */
export const Default: Story = {};
