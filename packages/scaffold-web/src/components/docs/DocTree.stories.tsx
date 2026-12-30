import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { docNodes, docNodesWithArchived, storyDocActions } from "../../stories/fixtures";
import { DocTree } from "./DocTree";

/** The row's menu, opened: every row's menu items are in the page, so a play looks inside the one it opened. */
const openMenu = async (canvas: ReturnType<typeof within>, userEvent: { click: (el: Element) => Promise<void> }, title: string) => {
  const summary = canvas.getByLabelText(`Actions for ${title}`);
  await userEvent.click(summary);
  return within(summary.closest("details")!);
};

const meta = {
  title: "Docs/DocTree",
  component: DocTree,
  // In the app it sits in the sidebar, under its collection's row.
  decorators: [(Story) => <aside className="sidebar"><nav className="nav" aria-label="Docs"><Story /></nav></aside>],
  args: { tree: docNodes, active: undefined, onOpen: fn(), onNewChild: fn(), onMove: fn(), collection: "arch", actions: storyDocActions(fn), showArchived: false, onShowArchived: fn() },
} satisfies Meta<typeof DocTree>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A collection's pages: a page with two under it, a diagram and a file. Click to open; drag to reorder or nest. */
export const Tree: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Storage" }));
    await expect(args.onOpen).toHaveBeenCalledWith(expect.objectContaining({ slug: "storage" }));
    await userEvent.click(canvas.getByRole("button", { name: "New diagram inside Overview" }));
    await expect(args.onNewChild).toHaveBeenCalledWith(expect.objectContaining({ slug: "overview" }), "diagram");
  },
};

/** The open doc is highlighted. */
export const Active: Story = { args: { active: "auth" } };

/** A page with children folded away. */
export const Collapsed: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getAllByRole("button", { name: "Collapse" })[0]!);
    await expect(canvas.queryByRole("button", { name: "Storage" })).not.toBeInTheDocument();
  },
};

export const Empty: Story = { args: { tree: [] } };

/** A row's menu archives the page (after a dialog, which the workspace opens). */
export const ArchiveFromMenu: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const menu = await openMenu(canvas, userEvent, "Overview");
    await expect(menu.queryByRole("menuitem", { name: "Delete permanently" })).not.toBeInTheDocument();
    await userEvent.click(menu.getByRole("menuitem", { name: "Archive" }));
    await expect(args.actions!.archive).toHaveBeenCalledWith({ id: "doc_overview", title: "Overview", kind: "markdown", collection: "arch" });
  },
};

/** The foot's toggle asks for the archived docs. */
export const ShowArchivedToggle: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show archived" }));
    await expect(args.onShowArchived).toHaveBeenCalledWith(true);
  },
};

/** With Show archived on: the archived page greyed with its badge, the toggle now Hide archived. */
export const ArchivedListed: Story = { args: { tree: docNodesWithArchived, showArchived: true } };

/** With Show archived: the archived page greyed with its badge; its menu restores it or, for an admin, deletes it for good. */
export const WithArchived: Story = {
  args: { tree: docNodesWithArchived, showArchived: true },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("button", { name: "Hide archived" })).toBeVisible();
    // An archived doc can't take new pages; the pages under it can.
    await expect(canvas.queryByRole("button", { name: "New page inside Legacy API" })).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "New page inside v1 endpoints" })).toBeInTheDocument();
    const menu = await openMenu(canvas, userEvent, "Legacy API");
    await expect(menu.queryByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
    await userEvent.click(menu.getByRole("menuitem", { name: "Delete permanently" }));
    await expect(args.actions!.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "doc_legacy-api" }));
  },
};

/** A member sees Restore on an archived page, but no Delete permanently. */
export const ArchivedForMember: Story = {
  args: { tree: docNodesWithArchived, showArchived: true, actions: storyDocActions(fn, false) },
  play: async ({ canvas, userEvent, args }) => {
    const menu = await openMenu(canvas, userEvent, "Legacy API");
    await expect(menu.queryByRole("menuitem", { name: "Delete permanently" })).not.toBeInTheDocument();
    await userEvent.click(menu.getByRole("menuitem", { name: "Restore" }));
    await expect(args.actions!.restore).toHaveBeenCalledWith(expect.objectContaining({ id: "doc_legacy-api" }));
  },
};
