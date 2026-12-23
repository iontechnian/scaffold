import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { beforeAfterSection, imagesSection, linkSection, noteSection, testRunSection } from "../../../stories/fixtures";
import { EvidenceSection } from "./EvidenceSection";

const meta = {
  title: "Task drawer/Evidence/EvidenceSection",
  component: EvidenceSection,
  args: { section: beforeAfterSection, onOpen: fn() },
} satisfies Meta<typeof EvidenceSection>;
export default meta;
type Story = StoryObj<typeof meta>;

export const BeforeAfter: Story = {};
export const Images: Story = { args: { section: imagesSection } };
export const TestRun: Story = { args: { section: testRunSection } };
export const Note: Story = { args: { section: noteSection } };
export const Link: Story = { args: { section: linkSection } };
