import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { docsWithDiagrams, overviewDiagrams, pageWithDiagrams } from "../../stories/fixtures";
import { UnusedDiagrams } from "./UnusedDiagrams";

/** A page's diagrams its text no longer embeds, drawn under it, to put back or delete (docs.md §10.4, DOCS-20). */
const meta = {
  title: "Docs/UnusedDiagrams",
  component: UnusedDiagrams,
  parameters: { api: { doc: docsWithDiagrams(), deleteDoc: (id: string) => ({ deleted: { id, uri: "", stable_uri: "", kind: "diagram", title: "" }, descendants: [] }) } },
  decorators: [(Story) => <div style={{ maxWidth: 760 }}><Story /></div>],
  args: { diagrams: overviewDiagrams, content: pageWithDiagrams().content!, onAuthRequired: fn() },
} satisfies Meta<typeof UnusedDiagrams>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Reading the page: Old deployment, no longer in the text, with Delete. */
export const Reading: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Unused diagrams" })).toBeVisible();
    await expect(canvas.queryByText("Token flow")).toBeNull();
  },
};

/** In the editor: Insert puts its embed back at the cursor. */
export const InEditor: Story = {
  args: { onInsert: fn() },
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Insert" }));
    await expect(args.onInsert).toHaveBeenCalledWith("![Old deployment](doc://arch/doc_olddeploy)");
  },
};

/** An embed removed in the draft only: Delete waits for the page to be saved without it. */
export const RemovedInDraft: Story = {
  args: { onInsert: fn(), content: "Website is a React app talking to one Node server." },
  play: async ({ canvas }) => {
    const deletes = await canvas.findAllByRole("button", { name: "Delete" });
    await expect(deletes[0]).toBeDisabled();
    await expect(deletes[1]).toBeEnabled();
  },
};

/** Every diagram is in the text: nothing shows. */
export const AllUsed: Story = { args: { diagrams: overviewDiagrams.slice(0, 1) } };
