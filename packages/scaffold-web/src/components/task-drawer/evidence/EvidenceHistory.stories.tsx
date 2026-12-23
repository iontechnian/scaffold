import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ApiError, pending } from "../../../stories/api-stub";
import { actors, evidenceHistory, evidenceRecord, supersededRecord, withdrawnRecord } from "../../../stories/fixtures";
import { EvidenceHistory } from "./EvidenceHistory";

const meta = {
  title: "Task drawer/Evidence/EvidenceHistory",
  component: EvidenceHistory,
  args: { taskRef: "WEB-2", history: evidenceHistory, actors: new Map(actors.map((a) => [a.id, a])) },
  parameters: { api: { listEvidence: () => [supersededRecord, withdrawnRecord, evidenceRecord()] } },
} satisfies Meta<typeof EvidenceHistory>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Collapsed: one line for the superseded and withdrawn records. */
export const Collapsed: Story = {};

/** Opening a line reads every record and shows that one in full. */
export const OpenRecord: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText(/Earlier evidence/));
    await userEvent.click(canvas.getByRole("button", { name: /Mobile layout/ }));
    await expect(await canvas.findByText(/Withdrawn by Sam/)).toBeVisible();
  },
};

/** While the records are read. */
export const Loading: Story = {
  parameters: { api: { listEvidence: () => pending() } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText(/Earlier evidence/));
    await userEvent.click(canvas.getByRole("button", { name: /Mobile layout/ }));
  },
};

/** A failed read shows the error in place of the record. */
export const ReadFailed: Story = {
  parameters: { api: { listEvidence: () => Promise.reject(new ApiError("Task WEB-2 not found.", "Check the ref with query_tasks.")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText(/Earlier evidence/));
    await userEvent.click(canvas.getByRole("button", { name: /Mobile layout/ }));
    await expect(await canvas.findByText(/Task WEB-2 not found/)).toBeVisible();
  },
};

/** Nothing renders without history. */
export const None: Story = { args: { history: [] } };
