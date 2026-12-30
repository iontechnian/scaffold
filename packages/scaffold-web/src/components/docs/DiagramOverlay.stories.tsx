import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen } from "storybook/test";
import { diagramEdits, systemDiagram } from "../../stories/fixtures";
import { DiagramOverlay } from "./DiagramOverlay";

const edits = diagramEdits(systemDiagram);

/** A page's diagram over the whole window: Full screen (the viewer) or Edit diagram (the editor), DOCS-20. */
const meta = {
  title: "Docs/DiagramOverlay",
  component: DiagramOverlay,
  parameters: { layout: "fullscreen", api: { applyDiagramOps: edits.applyDiagramOps } },
  beforeEach: () => edits.reset(),
  args: { diagram: { id: "doc_tokenflow", title: "Token flow", document: systemDiagram(), version: 1 }, editing: false, editable: true, onClose: fn() },
} satisfies Meta<typeof DiagramOverlay>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Full screen: the viewer with its inspector; Close (or Escape) returns to the page. */
export const FullScreen: Story = {
  play: async ({ args, userEvent }) => {
    await expect(await screen.findByRole("dialog", { name: "Diagram: Token flow" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledWith(null);
  },
};

/** At a node a deep link named: selected, its inspector open. */
export const AtNode: Story = { args: { section: "node=api" } };

/** Edit diagram: the editor over the page; Done saves and goes back to viewing. */
export const Editing: Story = {
  args: { editing: true },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Done" }));
    await expect(await screen.findByRole("button", { name: "Edit" })).toBeVisible();
  },
};

/** A standalone diagram embedded in a page: Full screen only, no Edit. */
export const NotOwned: Story = { args: { editable: false } };

/** The editor open over the page, its toolbar and canvas, before anything changes. */
export const EditorOpen: Story = { args: { editing: true } };
