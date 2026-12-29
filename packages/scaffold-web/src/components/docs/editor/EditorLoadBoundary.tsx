import { Component, useSyncExternalStore, type ReactNode } from "react";
import type { DraftSession } from "./drafts";

interface Props {
  /** The draft the fallback textarea edits. */
  session: DraftSession;
  /** Loads the editor again (a new lazy import). */
  onRetry: () => void;
  children: ReactNode;
}

/** The draft's text in a plain textarea, the editor D42 had: always loads. */
function PlainInput({ session }: { session: DraftSession }) {
  const value = useSyncExternalStore(session.subscribe, () => session.draft.content);
  return (
    <textarea
      className="doc-editor-plain"
      value={value}
      onChange={(e) => {
        const content = e.target.value;
        session.update((d) => ({ ...d, content }));
      }}
      spellCheck
      aria-label="Page content (markdown)"
      placeholder="Write the page here."
    />
  );
}

/**
 * Keeps a failed load of the editor's chunk to the editor (a tab opened before a redeploy asks for
 * a chunk that's gone, or the network drops): the draft stays editable in a plain textarea, with
 * a way to try loading the editor again, rather than React unmounting the app and its drafts.
 */
export class EditorLoadBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("Couldn't load the page editor:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const retry = () => {
      this.props.onRetry();
      this.setState({ failed: false });
    };
    return (
      <>
        <div className="banner warn">
          The editor didn't load, so this is the plain markdown; your text is kept.{" "}
          <button className="link" onClick={retry}>
            Try again
          </button>
        </div>
        <PlainInput session={this.props.session} />
      </>
    );
  }
}
