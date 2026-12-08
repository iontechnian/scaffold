import type { Meta, StoryObj } from "@storybook/react-vite";
import { systemDiagram } from "../test/fixtures.js";
import { DiagramEditor } from "./DiagramEditor.js";
import { memorySaver, storyEnv } from "./stories/story-env.js";

const meta = {
  title: "Diagram/DiagramEditor",
  component: DiagramEditor,
  parameters: { layout: "fullscreen" },
  decorators: [(Story) => <div style={{ height: "100vh", display: "flex" }}><Story /></div>],
  args: { stored: { document: systemDiagram(), version: 1 }, env: storyEnv, saver: memorySaver(systemDiagram()) },
} satisfies Meta<typeof DiagramEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Edits are saved to memory, so this behaves like the app without a server. */
export const System: Story = {};
