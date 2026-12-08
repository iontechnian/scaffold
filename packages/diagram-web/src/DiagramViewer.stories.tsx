import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { systemDiagram } from "../test/fixtures.js";
import { DiagramViewer } from "./DiagramViewer.js";
import { storyEnv } from "./stories/story-env.js";

const meta = {
  title: "Diagram/DiagramViewer",
  component: DiagramViewer,
  parameters: { layout: "fullscreen" },
  decorators: [(Story) => <div style={{ height: "100vh", display: "flex" }}><Story /></div>],
  args: { doc: systemDiagram(), env: storyEnv, onSelect: fn() },
} satisfies Meta<typeof DiagramViewer>;
export default meta;
type Story = StoryObj<typeof meta>;

export const System: Story = {};

/** A deep link to a node: selected, centred, with the inspector open. */
export const NodeSelected: Story = { args: { focus: { kind: "node", id: "api" } } };

export const Empty: Story = { args: { doc: { ...systemDiagram(), nodes: [], edges: [], groups: [], layout: { nodes: {}, groups: {}, edges: {} } } } };
