import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { systemDiagram } from "../../test/fixtures.js";
import type { DiagramSelection } from "../selection.js";
import { DiagramEmbed } from "./DiagramEmbed.js";

const openHref = (sel: DiagramSelection | null): string | null => (sel && sel.kind !== "group" ? `#doc://arch/system#${sel.kind}=${sel.id}` : "#doc://arch/system");

/** A diagram inside a page: as high as it needs at the page's width, with its caption and "Open diagram". */
const meta = {
  title: "Diagram/DiagramEmbed",
  component: DiagramEmbed,
  decorators: [(Story) => <div style={{ maxWidth: 760 }}><Story /></div>],
  args: { doc: systemDiagram(), title: "System overview", openHref, onOpen: fn() },
} satisfies Meta<typeof DiagramEmbed>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Untitled embed: the diagram doc's title is the caption. */
export const System: Story = {};

export const WithCaption: Story = { args: { caption: "How a request reaches the database" } };

/** `#node=api`: selected and centred; "Open diagram" opens on it. */
export const FocusedNode: Story = { args: { focus: { kind: "node", id: "api" } } };

/** A `#node=` the diagram doesn't have. */
export const MissingNode: Story = { args: { focus: { kind: "node", id: "cache" } } };

/** No link to open the diagram (e.g. a page shown outside the app). */
export const NoOpenLink: Story = { args: { openHref: () => null } };

export const Empty: Story = {
  args: { doc: { ...systemDiagram(), nodes: [], edges: [], groups: [], layout: { nodes: {}, groups: {}, edges: {} } } },
};

/** Nodes without a position are laid out on load (ELK, loaded lazily). */
export const Unplaced: Story = { args: { doc: { ...systemDiagram(), layout: { nodes: {}, groups: {}, edges: {} } } } };

/** The app's own controls in the caption (Full screen, Edit diagram), as for a diagram a page owns: no "Open diagram". */
export const WithActions: Story = {
  args: {
    openHref: () => null,
    actions: (
      <>
        <button type="button" className="dg-embed-action">Full screen</button>
        <button type="button" className="dg-embed-action">Edit diagram</button>
      </>
    ),
  },
};
