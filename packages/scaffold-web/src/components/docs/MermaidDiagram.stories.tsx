import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { mermaidBroken, mermaidFlowchart, mermaidMalicious, mermaidSequence } from "../../stories/fixtures";
import { MermaidDiagram } from "./MermaidDiagram";

/** How long the first drawing may take: the library is a lazily loaded chunk. */
const LOAD_MS = 15_000;

/** A ```mermaid block's diagram (DOCS-22, D101), drawn in the browser by the lazily loaded library. */
const meta = {
  title: "Docs/MermaidDiagram",
  component: MermaidDiagram,
  decorators: [(Story) => <div className="md" style={{ maxWidth: 720 }}><Story /></div>],
  args: { source: mermaidFlowchart, variant: "reading" },
} satisfies Meta<typeof MermaidDiagram>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A flowchart, scaled to the page's width. */
export const Flowchart: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector(".mermaid-diagram svg")).not.toBeNull(), { timeout: LOAD_MS });
  },
};

/** Any Mermaid type draws: here a sequence diagram. */
export const Sequence: Story = {
  args: { source: mermaidSequence },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector(".mermaid-diagram svg")).not.toBeNull(), { timeout: LOAD_MS });
  },
};

/** The dark theme, as the app draws it when the system is dark. */
export const Dark: Story = {
  args: { theme: "dark" },
  decorators: [(Story) => <div style={{ background: "#16171d", padding: 16, colorScheme: "dark" }}><Story /></div>],
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector(".mermaid-diagram svg")).not.toBeNull(), { timeout: LOAD_MS });
  },
};

/** Bad syntax: the source stays, with Mermaid's message under it, never its error drawing. */
export const BadSyntax: Story = {
  args: { source: mermaidBroken },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("alert", {}, { timeout: LOAD_MS })).toHaveTextContent("line 2");
    await expect(canvasElement.querySelector("svg")).toBeNull();
    await expect(canvasElement.querySelector(".mermaid-source")).toHaveTextContent("A -->");
  },
};

/** The error alone, under the source the live preview is editing. */
export const PreviewError: Story = {
  args: { source: mermaidBroken, variant: "preview" },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("alert", {}, { timeout: LOAD_MS })).toBeVisible();
    await expect(canvasElement.querySelector(".mermaid-source")).toBeNull();
  },
};

/** A malicious source is inert: labels show their tags as text, and nothing has a handler, a script or a script link. */
export const Malicious: Story = {
  args: { source: mermaidMalicious },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector(".mermaid-diagram svg")).not.toBeNull(), { timeout: LOAD_MS });
    const svg = canvasElement.querySelector(".mermaid-diagram svg")!;
    await expect(svg.querySelectorAll("script, img, foreignObject, iframe")).toHaveLength(0);
    const handlers = [...svg.querySelectorAll("*")].flatMap((el) => el.getAttributeNames().filter((n) => n.startsWith("on")));
    await expect(handlers).toEqual([]);
    await expect(svg.querySelector('[href^="javascript:"], [*|href^="javascript:"]')).toBeNull();
    // The tags show as text (Mermaid lays each word of a label out on its own).
    await expect(svg).toHaveTextContent("onerror=alert(1)>");
    await expect(svg).toHaveTextContent("<script>alert(2)</script>");
  },
};
