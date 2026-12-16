import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SpaceRepoForm } from "./SpaceRepoForm";

const meta = {
  title: "GitHub/SpaceRepoForm",
  component: SpaceRepoForm,
  args: { busy: false, onSave: fn(async () => true) },
} satisfies Meta<typeof SpaceRepoForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NewRepo: Story = {};
export const Changing: Story = { args: { current: "acme/web", onCancel: fn() } };
export const Checking: Story = { args: { busy: true } };
