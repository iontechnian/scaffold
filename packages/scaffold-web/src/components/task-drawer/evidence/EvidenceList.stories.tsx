import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { actors, evidenceHistory, evidenceRecord, supersededRecord, taskDetail, withdrawnRecord } from "../../../stories/fixtures";
import { EvidenceList } from "./EvidenceList";

const meta = {
  title: "Task drawer/Evidence/EvidenceList",
  component: EvidenceList,
  args: { task: taskDetail({ evidence: [evidenceRecord()], evidence_history: evidenceHistory }), actors: new Map(actors.map((a) => [a.id, a])), onChanged: fn() },
  parameters: {
    api: {
      listEvidence: () => [supersededRecord, withdrawnRecord, evidenceRecord()],
      withdrawEvidence: (id: string, reason: string) => evidenceRecord({ id, status: "withdrawn", withdrawn_reason: reason, withdrawn_by: "sam" }),
    },
  },
} satisfies Meta<typeof EvidenceList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One current record, with two earlier ones collapsed below. */
export const Records: Story = {};

/** No evidence yet. */
export const Empty: Story = { args: { task: taskDetail() } };

/** Withdrawing goes through `api.withdrawEvidence`, then tells the drawer to reread. */
export const Withdraw: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Withdraw" }));
    await userEvent.type(canvas.getByLabelText("Reason for withdrawing"), "Wrong branch");
    await userEvent.click(canvas.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(args.onChanged).toHaveBeenCalled());
  },
};

/** Add evidence opens the form in place of the button. */
export const Adding: Story = {
  args: { task: taskDetail() },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Add evidence/ }));
    await expect(canvas.getByRole("form", { name: "Add evidence" })).toBeVisible();
  },
};
