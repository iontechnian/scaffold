import type { Meta, StoryObj } from "@storybook/react-vite";
import { CopyButton } from "./CopyButton";

const meta = {
  title: "Tokens/CopyButton",
  component: CopyButton,
  args: { text: "scf_story_secret_0123456789" },
} satisfies Meta<typeof CopyButton>;
export default meta;
type Story = StoryObj<typeof meta>;

// A click's answer ("Copied", or "Select and copy it" without clipboard access) depends on the browser's
// clipboard permission, so the stories show the button only.
export const Default: Story = {};
export const CustomLabel: Story = { args: { label: "Copy config" } };
