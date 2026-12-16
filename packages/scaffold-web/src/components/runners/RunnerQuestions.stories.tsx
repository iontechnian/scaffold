import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { question } from "../../stories/fixtures";
import { RunnerQuestions } from "./RunnerQuestions";

const meta = { title: "Runners/RunnerQuestions", component: RunnerQuestions, args: { questions: [question()], onOpenTask: fn() } } satisfies Meta<typeof RunnerQuestions>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The question in markdown; its task opens in the drawer. */
export const OneQuestion: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /WEB-7/ }));
    await expect(args.onOpenTask).toHaveBeenCalledWith("WEB-7");
  },
};
/** Parked without a question among the task's recent comments. */
export const WithoutQuestionComment: Story = { args: { questions: [question({ question: null })] } };
export const None: Story = { args: { questions: [] } };
