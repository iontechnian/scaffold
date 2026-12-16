import type { Meta, StoryObj } from "@storybook/react-vite";
import { RunnerStatusBadge } from "./RunnerStatusBadge";

const meta = { title: "Runners/RunnerStatusBadge", component: RunnerStatusBadge, args: { status: "online" } } satisfies Meta<typeof RunnerStatusBadge>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Online: Story = {};
export const Offline: Story = { args: { status: "offline" } };
