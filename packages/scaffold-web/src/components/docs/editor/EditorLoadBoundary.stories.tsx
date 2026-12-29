import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { docPage } from "../../../stories/fixtures";
import { DraftSession } from "./drafts";
import { EditorLoadBoundary } from "./EditorLoadBoundary";

/** Stands in for the editor's chunk failing to load (a stale chunk after a redeploy). */
function FailedChunk(): never {
  throw new Error("Failed to fetch dynamically imported module: /assets/LiveEditor-old.js");
}

const meta = {
  title: "Docs/Editor/EditorLoadBoundary",
  component: EditorLoadBoundary,
  loaders: [() => ({ session: new DraftSession(docPage()) })],
  render: (args, { loaded }) => (
    <EditorLoadBoundary {...args} session={loaded.session as DraftSession}>
      <FailedChunk />
    </EditorLoadBoundary>
  ),
  decorators: [(Story) => <div className="doc-editor"><div className="doc-editor-write"><Story /></div></div>],
  args: { session: new DraftSession(docPage()), onRetry: fn(), children: null },
} satisfies Meta<typeof EditorLoadBoundary>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The editor didn't load: the draft stays editable in a plain textarea, with a way to try again. */
export const LoadFailed: Story = {
  play: async ({ canvas, userEvent, args, loaded }) => {
    const input = await canvas.findByRole("textbox", { name: "Page content (markdown)" });
    await userEvent.type(input, " Still editable.");
    await waitFor(() => expect((loaded.session as DraftSession).draft.content).toContain("Still editable."));
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};
