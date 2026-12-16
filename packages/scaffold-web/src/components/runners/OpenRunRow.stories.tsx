import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { activeRun, run, waitingRun } from "../../stories/fixtures";
import { OpenRunRow } from "./OpenRunRow";

const meta = {
  title: "Runners/OpenRunRow",
  component: OpenRunRow,
  args: { run: activeRun, onOpenTask: fn() },
  decorators: [(Story) => <ul className="run-list"><Story /></ul>],
} satisfies Meta<typeof OpenRunRow>;
export default meta;
type Story = StoryObj<typeof meta>;

/** In its check stage, with a PR and usage so far; its task opens in the drawer. */
export const Working: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /WEB-2/ }));
    await expect(args.onOpenTask).toHaveBeenCalledWith("WEB-2");
  },
};
export const Waiting: Story = { args: { run: waitingRun } };
/** Just opened: no stage, PR or usage yet. */
export const JustOpened: Story = { args: { run: run() } };
/** Its task was deleted. */
export const DeletedTask: Story = { args: { run: run({ task: { id: "tsk_gone", ref: null, title: null, link: "task://tsk_gone" } }) } };
