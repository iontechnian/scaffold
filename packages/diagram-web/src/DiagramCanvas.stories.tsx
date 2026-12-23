import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { systemDiagram } from "../test/fixtures.js";
import { DiagramCanvas } from "./DiagramCanvas.js";

/** The read-only canvas alone, without the viewer's inspector; selection comes from the args. */
const meta = {
  title: "Diagram/DiagramCanvas",
  component: DiagramCanvas,
  parameters: { layout: "fullscreen" },
  decorators: [(Story) => <div style={{ height: "100vh" }}><Story /></div>],
  args: { doc: systemDiagram(), selection: null, onSelectionChange: fn() },
} satisfies Meta<typeof DiagramCanvas>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Fitted to the whole diagram. */
export const System: Story = {};

export const NodeSelected: Story = { args: { selection: { kind: "node", id: "api" } } };

export const EdgeSelected: Story = { args: { selection: { kind: "edge", id: "web-api" } } };

export const GroupSelected: Story = { args: { selection: { kind: "group", id: "server" } } };

/** A deep link's node: centred, zoomed in to at least 100%. */
export const Focused: Story = { args: { selection: { kind: "node", id: "db" }, focus: { kind: "node", id: "db" } } };

/** The stored viewport opens as it is rather than fitting the diagram. */
export const StoredViewport: Story = {
  args: { doc: { ...systemDiagram(), layout: { ...systemDiagram().layout, viewport: { x: 40, y: 40, zoom: 0.6 } } } },
};
