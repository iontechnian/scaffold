import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { diagramPage, ownedDiagramPage } from "../../stories/fixtures";
import EmbeddedDiagram from "./EmbeddedDiagram";

const meta = {
  title: "Docs/EmbeddedDiagram",
  component: EmbeddedDiagram,
  args: { uri: "doc://arch/system-overview", caption: "The system", page: diagramPage() },
} satisfies Meta<typeof EmbeddedDiagram>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A standalone diagram embedded in markdown, with its caption, "Full screen" and a link to open it in Docs. */
export const Embedded: Story = {};

/** Embedded at a node (`#node=api`): that node is selected. */
export const AtNode: Story = { args: { uri: "doc://arch/system-overview#node=api", caption: "The API" } };

/** A diagram a page owns: "Full screen" and "Edit diagram" (over the page), no "Open diagram" (DOCS-20). */
export const Owned: Story = {
  args: { uri: "doc://arch/doc_tokenflow", caption: "Token flow", page: ownedDiagramPage() },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Edit diagram" })).toBeVisible();
    await expect(canvas.queryByText(/Open diagram/)).toBeNull();
  },
};

/** A deep link into the page selected a node in it (`block=doc_tokenflow:node=db`). */
export const DeepLinked: Story = { args: { uri: "doc://arch/doc_tokenflow", caption: "Token flow", page: ownedDiagramPage(), focusFragment: "node=db" } };
