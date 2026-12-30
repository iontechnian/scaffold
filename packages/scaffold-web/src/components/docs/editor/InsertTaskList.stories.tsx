import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { task } from "../../../stories/fixtures";
import { InsertTaskList } from "./InsertTaskList";

/** The page editor's Insert task list (DOCS-21): a filter or picked tasks, written as a ```tasks block at the cursor. */
const meta = {
  title: "Docs/Editor/InsertTaskList",
  component: InsertTaskList,
  decorators: [(Story) => <div style={{ display: "flex", justifyContent: "flex-end", padding: "8px 8px 560px" }}><Story /></div>],
  args: { content: "Intro.\n\n```tasks\nid: tasks\nids: [WEB-1]\n```", onInsert: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof InsertTaskList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The filter form open: Insert waits for a filter. */
export const FilterForm: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Insert task list"));
    await expect(canvas.getByRole("button", { name: "Insert" })).toBeDisabled();
    await expect(await canvas.findByRole("option", { name: /WEB · / })).toBeInTheDocument();
  },
};

/** A space and a status picked, then inserted: the block's YAML, with an id the page doesn't use yet. */
export const InsertFilter: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(canvas.getByText("Insert task list"));
    await userEvent.selectOptions(canvas.getByLabelText("Space"), await canvas.findByRole("option", { name: /WEB · / }));
    await userEvent.click(canvas.getByRole("checkbox", { name: "To Do" }));
    await userEvent.click(canvas.getByRole("button", { name: "Insert" }));
    await expect(args.onInsert).toHaveBeenCalledWith("```tasks\nid: tasks-2\nspace: WEB\nstatus: [To Do]\n```");
  },
};

/** Pick tasks: search by ref or title, picked refs as chips. */
export const PickTasks: Story = {
  parameters: { api: { queryTasks: () => ({ tasks: [task({ ref: "WEB-12", title: "Sign-in page" }), task({ ref: "WEB-14", title: "Board drag and drop" })], total: 2, has_more: false }) } },
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(canvas.getByText("Insert task list"));
    await userEvent.type(canvas.getByLabelText("List title"), "Launch");
    await userEvent.click(canvas.getByRole("tab", { name: "Pick tasks" }));
    await userEvent.type(canvas.getByLabelText("Find tasks"), "sign");
    await userEvent.click(await canvas.findByRole("button", { name: /^WEB-12 Sign-in/ }));
    await expect(canvas.getByRole("list", { name: "Picked tasks" })).toHaveTextContent("WEB-12");
    await userEvent.click(canvas.getByRole("button", { name: "Insert" }));
    await expect(args.onInsert).toHaveBeenCalledWith("```tasks\nid: launch\ntitle: Launch\nids: [WEB-12]\n```");
  },
};
