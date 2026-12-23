import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { diagramPage, overviewContent, overviewOutline } from "../../stories/fixtures";
import { MarkdownPage } from "./MarkdownPage";

const meta = {
  title: "Docs/MarkdownPage",
  component: MarkdownPage,
  args: { content: overviewContent, outline: overviewOutline, uri: "doc://arch/overview", section: undefined },
} satisfies Meta<typeof MarkdownPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A page: each heading gets a `#` link to its section, with the slug from the server's outline. */
export const Page: Story = {
  play: async ({ canvas }) => {
    const link = canvas.getByRole("link", { name: "Link to section Data" });
    await expect(link).toHaveAttribute("data-link", "doc://arch/overview#data");
  },
};

/** Opened at a section (a `doc://arch/overview#backups` link). */
export const AtSection: Story = { args: { section: "backups" } };

/** An embedded diagram (`![caption](doc://...)`) is drawn in the page; its doc comes from `api.doc`. */
export const WithEmbeddedDiagram: Story = {
  args: { content: "The services at a glance:\n\n![The system](doc://arch/system-overview)\n\nDetails below.", outline: [] },
  parameters: { api: { doc: () => diagramPage() } },
};
