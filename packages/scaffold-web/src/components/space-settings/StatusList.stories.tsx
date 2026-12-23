import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../../stories/api-stub";
import { storyApply } from "../../stories/apply";
import { space } from "../../stories/fixtures";
import { StatusList } from "./StatusList";

const meta = {
  title: "Space settings/StatusList",
  component: StatusList,
  decorators: [(Story) => <div className="settings"><Story /></div>],
  args: { space: space(), busy: false, apply: storyApply(), onError: fn() },
  parameters: { api: { reorderStatuses: () => space(), updateStatus: () => space(), createStatus: () => space(), deleteStatus: () => space() } },
} satisfies Meta<typeof StatusList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A status still in use: the server answers with a count, and the dialog asks where its tasks go. */
export const DeleteInUse: Story = {
  parameters: {
    api: {
      deleteStatus: (_space: string, _status: string, moveTo?: string) =>
        moveTo ? space() : Promise.reject(new ApiError("Status In Review is used by 2 tasks.", "Pass move_to with another status.", { tasks_using_status: 2 })),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByTitle('Delete "In Review"'));
    await expect(await canvas.findByText(/2 tasks are in this status/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Move tasks and delete" }));
    await waitFor(() => expect(canvas.queryByText(/2 tasks are in this status/)).toBeNull());
  },
};

/** Any other failure goes to `onError` (the page's banner). */
export const DeleteFails: Story = {
  parameters: { api: { deleteStatus: () => Promise.reject(new ApiError("A space needs at least one done status.", "Add another done status first.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByTitle('Delete "Done"'));
    await waitFor(() => expect(args.onError).toHaveBeenCalled());
  },
};
