import type { Meta, StoryObj } from "@storybook/react-vite";
import { GitHubPermissions } from "./GitHubPermissions";

const meta = {
  title: "GitHub/Permissions",
  component: GitHubPermissions,
} satisfies Meta<typeof GitHubPermissions>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
