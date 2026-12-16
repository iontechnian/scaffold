import type { Meta, StoryObj } from "@storybook/react-vite";
import { activeRun, waitingRun } from "../../stories/fixtures";
import { RunStages } from "./RunStages";

const meta = { title: "Runners/RunStages", component: RunStages, args: { stages: waitingRun.stages } } satisfies Meta<typeof RunStages>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Build, a failed review, the follow-up and the hand-off. */
export const AfterReview: Story = {};
export const Running: Story = { args: { stages: activeRun.stages } };
export const NoStages: Story = { args: { stages: [] } };
