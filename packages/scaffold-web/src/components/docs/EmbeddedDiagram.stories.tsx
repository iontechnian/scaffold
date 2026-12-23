import type { Meta, StoryObj } from "@storybook/react-vite";
import { diagramPage } from "../../stories/fixtures";
import EmbeddedDiagram from "./EmbeddedDiagram";

const meta = {
  title: "Docs/EmbeddedDiagram",
  component: EmbeddedDiagram,
  args: { uri: "doc://arch/system-overview", caption: "The system", page: diagramPage() },
} satisfies Meta<typeof EmbeddedDiagram>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A diagram embedded in markdown, with its caption and a link to open it in Docs. */
export const Embedded: Story = {};

/** Embedded at a node (`#node=api`): that node is selected. */
export const AtNode: Story = { args: { uri: "doc://arch/system-overview#node=api", caption: "The API" } };
