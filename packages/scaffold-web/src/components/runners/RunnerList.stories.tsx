import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { offlineRunner, runner } from "../../stories/fixtures";
import { RunnerList } from "./RunnerList";

const meta = {
  title: "Runners/RunnerList",
  component: RunnerList,
  args: { runners: [runner(), offlineRunner], selected: "sandbox-1", onSelect: fn() },
  decorators: [(Story) => <div style={{ width: 220 }}><Story /></div>],
} satisfies Meta<typeof RunnerList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One online and one offline runner; the first is selected. Pressing the other selects it. */
export const TwoRunners: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("button", { name: /sandbox-1/ })).toHaveAttribute("aria-current", "true");
    await userEvent.click(canvas.getByRole("button", { name: /sandbox-2/ }));
    await expect(args.onSelect).toHaveBeenCalledWith("sandbox-2");
  },
};
