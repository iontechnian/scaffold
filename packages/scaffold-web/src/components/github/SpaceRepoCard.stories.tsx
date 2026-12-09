import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { spaceRepo } from "../../stories/fixtures";
import { SpaceRepoCard } from "./SpaceRepoCard";

const meta = {
  title: "GitHub/SpaceRepoCard",
  component: SpaceRepoCard,
  args: { repo: { ...spaceRepo(), repo: "acme/web" }, busy: false, admin: true, canChange: true, onChange: fn(), onClear: fn(async () => true) },
} satisfies Meta<typeof SpaceRepoCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Admin: Story = {};
export const NotConnected: Story = { args: { canChange: false } };
export const Member: Story = { args: { admin: false } };
