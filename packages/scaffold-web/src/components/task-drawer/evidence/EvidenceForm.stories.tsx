import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import type { AddEvidenceInput } from "../../../api";
import { ApiError } from "../../../stories/api-stub";
import { evidenceRecord } from "../../../stories/fixtures";
import { EvidenceForm } from "./EvidenceForm";

const meta = {
  title: "Task drawer/Evidence/EvidenceForm",
  component: EvidenceForm,
  args: { taskRef: "WEB-2", onAdded: fn(), onCancel: fn() },
  parameters: { api: { addEvidence: (ref: string, input: Omit<AddEvidenceInput, "task">) => evidenceRecord({ task_ref: ref, title: input.title, summary: input.summary ?? null }) } },
} satisfies Meta<typeof EvidenceForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a title, a summary and the section kinds to add. */
export const Empty: Story = {};

/** A title and a test run section, added through `api.addEvidence`. */
export const AddTestRun: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Title"), "Unit tests");
    await userEvent.click(canvas.getByRole("button", { name: "+ Test run" }));
    await userEvent.type(canvas.getByPlaceholderText("npm test"), "npm test");
    await userEvent.type(canvas.getByPlaceholderText("142 passed, 0 failed"), "42 passed, 0 failed");
    await userEvent.click(canvas.getByRole("button", { name: "Add evidence" }));
    await waitFor(() => expect(args.onAdded).toHaveBeenCalled());
  },
};

/** Without a title the form says what's missing and sends nothing. */
export const Incomplete: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add evidence" }));
    await expect(await canvas.findByRole("button", { name: "Add evidence" })).toBeVisible();
    await expect(args.onAdded).not.toHaveBeenCalled();
  },
};

/** The server's refusal shows above the buttons. */
export const Refused: Story = {
  parameters: { api: { addEvidence: () => Promise.reject(new ApiError("Task WEB-2 is archived.", "Unarchive it with update_task first.")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Title"), "Notes");
    await userEvent.click(canvas.getByRole("button", { name: "+ Note" }));
    await userEvent.type(canvas.getByPlaceholderText("What was checked and how"), "Checked by hand.");
    await userEvent.click(canvas.getByRole("button", { name: "Add evidence" }));
    await expect(await canvas.findByText(/Task WEB-2 is archived/)).toBeVisible();
  },
};
