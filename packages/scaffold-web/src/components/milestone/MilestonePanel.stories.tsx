import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError, pending } from "../../stories/api-stub";
import { attachmentDTO, attachments, releaseFolder } from "../../stories/fixtures";
import { MilestonePanel } from "./MilestonePanel";

const beta = { ...releaseFolder.lists[0]!, description: "The first release open to **beta testers**." };
const subject = `list://${beta.id}`;

const meta = {
  title: "Tasks/Milestone/Panel",
  component: MilestonePanel,
  decorators: [(Story) => <section className="milestone open"><Story /></section>],
  args: { list: beta, tick: 0, onSave: fn(), onError: fn() },
  parameters: { api: { attachments: () => attachments.map((a) => attachmentDTO(a, subject)) } },
} satisfies Meta<typeof MilestonePanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithAttachments: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Sign-in screen")).toBeVisible();
  },
};

export const NoAttachments: Story = { args: { list: { ...beta, description: null } }, parameters: { api: { attachments: () => [] } } };

export const LoadingAttachments: Story = { parameters: { api: { attachments: () => pending() } } };

/** The attachments couldn't be read: the panel says it retries on the next refresh. */
export const AttachmentsFail: Story = {
  parameters: { api: { attachments: () => Promise.reject(new ApiError("Service unavailable.")) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/couldn't be loaded/)).toBeVisible();
  },
};
