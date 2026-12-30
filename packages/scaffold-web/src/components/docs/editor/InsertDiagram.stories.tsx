import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { ApiError } from "../../../stories/api-stub";
import { ownedDiagramPage } from "../../../stories/fixtures";
import { InsertDiagram } from "./InsertDiagram";

/** The page editor's Insert diagram: a title, then an empty diagram the page owns, its embed at the cursor (DOCS-20). */
const meta = {
  title: "Docs/Editor/InsertDiagram",
  component: InsertDiagram,
  parameters: { api: { createPageDiagram: (_page: string, title: string) => ({ ...ownedDiagramPage({ title }), embed: `![${title}](doc://arch/doc_tokenflow)`, embedded: false, page: "doc://arch/overview", page_version: 3 }) } },
  decorators: [(Story) => <div style={{ display: "flex", justifyContent: "flex-end", padding: "8px 8px 160px" }}><Story /></div>],
  args: { pageId: "doc_overview", onCreated: fn(), onAuthRequired: fn() },
} satisfies Meta<typeof InsertDiagram>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Named and inserted: the new diagram's embed goes to the editor. */
export const Insert: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(canvas.getByText("Insert diagram"));
    await userEvent.type(canvas.getByLabelText("Title"), "Token flow");
    await userEvent.click(canvas.getByRole("button", { name: "Insert" }));
    await expect(args.onCreated).toHaveBeenCalledWith("![Token flow](doc://arch/doc_tokenflow)");
  },
};

/** The form open, before a title is typed. */
export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Insert diagram"));
    await expect(canvas.getByRole("button", { name: "Insert" })).toBeDisabled();
  },
};

/** The server refuses (an archived page): the reason and its hint show in the form. */
export const Refused: Story = {
  parameters: { api: { createPageDiagram: () => Promise.reject(new ApiError("Page arch/overview is archived.", "Unarchive it first.")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Insert diagram"));
    await userEvent.type(canvas.getByLabelText("Title"), "Token flow");
    await userEvent.click(canvas.getByRole("button", { name: "Insert" }));
    await expect(await canvas.findByText(/is archived/)).toBeVisible();
  },
};
