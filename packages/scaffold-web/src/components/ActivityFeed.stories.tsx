import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { actors } from "../stories/fixtures";
import { ActivityFeed } from "./ActivityFeed";

const meta = {
  title: "Activity/ActivityFeed",
  component: ActivityFeed,
  args: { tick: 0, actors, openTask: fn() },
} satisfies Meta<typeof ActivityFeed>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Entries grouped by day, newest first, from `api.activity` (the fixtures' entries). */
export const Entries: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click((await canvas.findAllByRole("button", { name: "WEB-6" }))[0]!);
    await expect(args.openTask).toHaveBeenCalledWith("WEB-6");
  },
};

export const Empty: Story = { parameters: { api: { activity: () => ({ entries: [], cursor: null }) } } };
