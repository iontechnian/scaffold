import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError } from "../../../stories/api-stub";
import { docSearchHits } from "../../../stories/fixtures";
import { DocPicker } from "./DocPicker";

const meta = {
  title: "Task drawer/Attachments/DocPicker",
  component: DocPicker,
  args: { attached: new Set(["doc://arch/auth"]), onPick: fn(async () => {}), onClose: fn() },
  parameters: { api: { searchDocs: (query: string) => ({ query, results: docSearchHits, more: false }) } },
} satisfies Meta<typeof DocPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Before a search: the search box and the note. */
export const Empty: Story = {};

/** A search lists the docs found; one already attached is marked and can't be picked. Picking one attaches it with the note, then closes. */
export const Pick: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Find a doc"), "auth");
    await userEvent.type(canvas.getByLabelText("Note"), "What to do if it breaks");
    const runbook = await canvas.findByRole("button", { name: /Sign-in outage/ });
    await expect(canvas.getByRole("button", { name: /Authentication/ })).toBeDisabled();
    await userEvent.click(runbook);
    await expect(args.onPick).toHaveBeenCalledWith(docSearchHits[1], "What to do if it breaks");
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
  },
};

/** A search that finds nothing. */
export const NoMatch: Story = {
  parameters: { api: { searchDocs: (query: string) => ({ query, results: [], more: false }) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Find a doc"), "billing");
    await expect(await canvas.findByText("No doc matches.")).toBeVisible();
  },
};

/** A failed search shows the error with its hint. */
export const SearchFailed: Story = {
  parameters: { api: { searchDocs: () => Promise.reject(new ApiError("Docs isn't loaded on this server.", "Ask an admin to enable the docs module.")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Find a doc"), "auth");
    await expect(await canvas.findByText(/Docs isn't loaded/)).toBeVisible();
  },
};
