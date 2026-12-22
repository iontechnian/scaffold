import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../../stories/api-stub";
import { archivedCollectionList, collections } from "../../stories/fixtures";
import { ArchivedCollections } from "./ArchivedCollections";

const meta = {
  title: "Docs/ArchivedCollections",
  component: ArchivedCollections,
  parameters: {
    api: {
      collections: () => [...collections, ...archivedCollectionList],
      updateCollection: (key: string) => ({ ...archivedCollectionList.find((c) => c.key === key)!, archived: undefined }),
    },
  },
  args: { tick: 0, onChanged: fn(), onError: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof ArchivedCollections>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Closed: only the toggle under All docs. */
export const Closed: Story = {};

/** Open: each archived collection with where it comes back, by name. */
export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived collections" }));
    await expect(await canvas.findByText(/returns to WEB \/ Release 1/)).toBeVisible();
  },
};

/** Restore unarchives it, drops its row and reloads the workspace. */
export const Restore: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived collections" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Restore collection Old site" }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
    await expect(canvas.queryByText("Old site")).not.toBeInTheDocument();
  },
};

export const NoneArchived: Story = {
  parameters: { api: { collections: () => collections } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived collections" }));
    await expect(await canvas.findByText("No archived collections.")).toBeVisible();
  },
};

/** The listing failed: a note here, and the error to the app. */
export const LoadFailed: Story = {
  parameters: { api: { collections: () => Promise.reject(new ApiError("The server is restarting.", "Try again in a minute.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived collections" }));
    await expect(await canvas.findByText("Couldn't load archived collections.")).toBeVisible();
    await expect(args.onError).toHaveBeenCalledWith("The server is restarting. Try again in a minute.");
  },
};
