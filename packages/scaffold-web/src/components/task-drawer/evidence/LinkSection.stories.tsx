import type { Meta, StoryObj } from "@storybook/react-vite";
import { linkSection } from "../../../stories/fixtures";
import { LinkSection } from "./LinkSection";

const meta = {
  title: "Task drawer/Evidence/LinkSection",
  component: LinkSection,
  args: { link: linkSection },
} satisfies Meta<typeof LinkSection>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A web link with its label, opened in a new tab. */
export const Web: Story = {};

/** A link to a task, opened in the app, shown by the task's title. */
export const InApp: Story = { args: { link: { ...linkSection, url: "task://WEB-3", label: null, link_title: "Fix the flaky upload test" } } };

/** A file range has no screen: shown as text. */
export const Text: Story = { args: { link: { ...linkSection, url: "file://src/sign-in.tsx#L10-L40", label: null } } };

/** A linked object that no longer exists is struck through. */
export const Missing: Story = { args: { link: { ...linkSection, url: "doc://arch/old-auth", label: null, link_title: null, missing: true } } };
