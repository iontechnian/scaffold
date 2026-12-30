import { Component, type MouseEvent, type ReactNode } from "react";
import { followLink, linkHref } from "../../links";

interface Props {
  /** The embedded link, shown instead when the embed fails. */
  uri: string;
  caption: string;
  /** Shown instead of the link when it fails (a task list falls back to its source). */
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Keeps a failed embed to itself (DIAG-8): if the diagram's lazy chunk can't load (a stale chunk
 * after a redeploy, the network) or drawing it throws, the embed falls back to the plain link it
 * replaced, rather than React unmounting the whole app.
 */
export class EmbedBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`Couldn't draw the embedded ${this.props.uri}:`, error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { uri, caption, fallback } = this.props;
    if (fallback !== undefined) return fallback;
    // The portal sits outside Markdown's click handler, so the link opens itself.
    const open = (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (followLink(uri)) e.preventDefault();
    };
    return (
      <a href={linkHref(uri) ?? "#"} data-link={uri} title={uri} className="doc-embed-fallback" onClick={open}>
        {caption || uri}
      </a>
    );
  }
}
