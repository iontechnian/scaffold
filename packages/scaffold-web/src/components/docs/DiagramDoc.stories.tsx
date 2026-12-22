import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { systemDiagram } from "../../stories/fixtures";
import DiagramDoc from "./DiagramDoc";

const meta = {
  title: "Docs/DiagramDoc",
  component: DiagramDoc,
  parameters: {
    layout: "fullscreen",
    // An edit saves through `api.applyDiagramOps`; here it answers with the version after it.
    api: { applyDiagramOps: (_id: string, _ops: unknown, version: number) => ({ uri: "doc://arch/system-overview", version: version + 1, changed: true, summary: null, document: systemDiagram() }) },
  },
  decorators: [(Story) => <div className="doc-view diagram" style={{ height: "100vh" }}><Story /></div>],
  args: { docId: "doc_system-overview", version: 3, document: systemDiagram(), editing: false, section: undefined, onSection: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof DiagramDoc>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Looking at the diagram: the canvas and its inspector. */
export const Viewing: Story = {};

/** Opened by a deep link to a node (`#node=api`): it is selected and centred. */
export const AtNode: Story = { args: { section: "node=api" } };

/** After the doc's Edit: the editor, saving its ops as the person works. */
export const Editing: Story = { args: { editing: true } };
