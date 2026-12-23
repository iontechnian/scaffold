import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { LinkList } from "./LinkList";

const meta = {
  title: "Task drawer/LinkList",
  component: LinkList,
  args: {
    links: [
      { ref: "WEB-3", title: "Fix the flaky upload test", status: "In Progress", status_category: "in_progress" },
      { ref: "WEB-5", title: "Rate-limit the sign-in form", status: "To Do", status_category: "todo" },
      { ref: "WEB-1", title: "Set up the repo", status: "Done", status_category: "done" },
    ],
    onOpen: fn(),
  },
} satisfies Meta<typeof LinkList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Linked tasks with their status; closed ones are dimmed. Clicking one opens it. */
export const Links: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByText("Rate-limit the sign-in form"));
    await expect(args.onOpen).toHaveBeenCalledWith("WEB-5");
  },
};

export const Empty: Story = { args: { links: [] } };
