import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { diagramPage, filterBlock, idsBlock, mermaidBroken, mermaidFence, mermaidFlowchart, mermaidSequence, overviewContent, overviewOutline } from "../../stories/fixtures";
import { clearTaskBlockCache } from "../../task-block-cache";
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

/** Task-list sections (DOCS-21): each ```tasks block drawn as its live list, resolved as the reader through `api.resolveBlocks`. */
export const WithTaskLists: Story = {
  args: {
    content: "## Open work\n\n```tasks\nid: ui-work\ntitle: UI work\nspace: WEB\ntags: [ui]\n```\n\n## Picked for the launch\n\n```tasks\nid: picked\nids: [WEB-12, WEB-3, WEB-404]\n```",
    outline: [],
  },
  beforeEach: () => clearTaskBlockCache(),
  parameters: { api: { resolveBlocks: (blocks: { source: string }[]) => ({ blocks: blocks.map((b) => (b.source.includes("ids:") ? idsBlock() : filterBlock())) }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Not found: WEB-404")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Open as a list" })).toBeVisible();
  },
};

/** Mermaid blocks (DOCS-22): each ```mermaid fence drawn as its diagram; a bad one keeps its source with Mermaid's message. */
export const WithMermaid: Story = {
  args: {
    content: `## How a build runs\n\n${mermaidFence(mermaidSequence)}\n\n## The pieces\n\n${mermaidFence(mermaidFlowchart)}\n\n## A typo\n\n${mermaidFence(mermaidBroken)}`,
    outline: [],
  },
  play: async ({ canvas, canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelectorAll(".mermaid-diagram svg")).toHaveLength(2), { timeout: 15_000 });
    await expect(await canvas.findByRole("alert")).toHaveTextContent("line 2");
  },
};
