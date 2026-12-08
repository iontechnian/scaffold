import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { systemDiagram } from "../test/fixtures.js";
import { DiagramEditor, type DiagramEditorProps } from "./DiagramEditor.js";
import { memorySaver, storyEnv } from "./stories/story-env.js";

/** The editor with its own in-memory saver, made on mount, so leaving the story and coming back starts afresh. */
function EditorInMemory(props: Omit<DiagramEditorProps, "saver">) {
  const [saver] = useState(() => memorySaver(props.stored.document));
  return <DiagramEditor {...props} saver={saver} />;
}

const meta = {
  title: "Diagram/DiagramEditor",
  component: EditorInMemory,
  parameters: { layout: "fullscreen" },
  decorators: [(Story) => <div style={{ height: "100vh", display: "flex" }}><Story /></div>],
  args: { stored: { document: systemDiagram(), version: 1 }, env: storyEnv },
} satisfies Meta<typeof EditorInMemory>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Edits are saved to memory, so this behaves like the app without a server. */
export const System: Story = {};
