import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { actors, evidenceRecord, supersededRecord, withdrawnRecord } from "../../../stories/fixtures";
import { EvidenceCard } from "./EvidenceCard";

const meta = {
  title: "Task drawer/Evidence/EvidenceCard",
  component: EvidenceCard,
  args: { record: evidenceRecord(), actors: new Map(actors.map((a) => [a.id, a])), onWithdraw: fn(async () => {}) },
} satisfies Meta<typeof EvidenceCard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A current record: before/after, a passing test run, a note and a link. Clicking an image opens the lightbox. */
export const Current: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /The error sits under the field/ }));
    await expect(await canvas.findByRole("dialog", { name: "Image 2 of 2" })).toBeVisible();
  },
};

/** Edited after it was added. */
export const Edited: Story = { args: { record: evidenceRecord({ updated_at: "2026-12-07T15:00:00.000Z", version: 2 }) } };

/** Withdraw opens the form; the reason goes to `onWithdraw`. */
export const Withdraw: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Withdraw" }));
    await userEvent.type(canvas.getByLabelText("Reason for withdrawing"), "Screenshots of the wrong branch");
    await userEvent.click(canvas.getByRole("button", { name: "Withdraw" }));
    await expect(args.onWithdraw).toHaveBeenCalledWith("Screenshots of the wrong branch");
  },
};

/** A superseded record from the history, with its failed run: no Withdraw. */
export const Superseded: Story = { args: { record: supersededRecord, onWithdraw: undefined } };

/** A withdrawn record says who withdrew it and why. */
export const Withdrawn: Story = { args: { record: withdrawnRecord, onWithdraw: undefined } };
