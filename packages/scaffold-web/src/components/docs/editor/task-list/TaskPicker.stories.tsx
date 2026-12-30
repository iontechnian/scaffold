import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { task } from "../../../../stories/fixtures";
import { TaskPicker } from "./TaskPicker";

/** Insert task list's picked tasks (DOCS-21): search by ref or title, picked refs as chips. */
const meta = {
  title: "Docs/Editor/TaskList/TaskPicker",
  component: TaskPicker,
  decorators: [(Story) => <form className="menu insert-diagram-form insert-task-list-form" style={{ position: "static", display: "flex" }}><Story /></form>],
  parameters: { api: { queryTasks: () => ({ tasks: [task({ ref: "WEB-12", title: "Sign-in page" }), task({ ref: "WEB-14", title: "Board drag and drop" })], total: 2, has_more: false }) } },
  args: { ids: ["WEB-12"], onChange: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof TaskPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Searching: an already picked task can't be picked again. */
export const Searching: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Find tasks"), "board");
    await expect(await canvas.findByRole("button", { name: /^WEB-12 Sign-in/ })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: /^WEB-14 Board/ }));
    await expect(args.onChange).toHaveBeenCalledWith(["WEB-12", "WEB-14"]);
  },
};

/** A typed ref can be added as it is. */
export const TypedRef: Story = {
  parameters: { api: { queryTasks: () => ({ tasks: [], total: 0, has_more: false }) } },
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Find tasks"), "ops-7");
    await userEvent.click(await canvas.findByRole("button", { name: /OPS-7/ }));
    await expect(args.onChange).toHaveBeenCalledWith(["WEB-12", "OPS-7"]);
  },
};
