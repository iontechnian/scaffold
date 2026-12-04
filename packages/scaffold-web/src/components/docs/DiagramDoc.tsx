import { DiagramViewer, fragmentOfSelection, selectionOfFragment, type DiagramDocument, type DiagramEnv, type DiagramSelection } from "@scaffold/diagram-web";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError, AuthRequired } from "../../api";
import { followLink, linkHref } from "../../links";
import { Markdown } from "../../util";

/**
 * What the canvas uses from the app: its markdown, the link table and the API's link descriptions.
 * Only a 400 (a link the server refused) is retried link by link; a 401 asks the person to sign in.
 */
function diagramEnv(onAuthRequired: () => void): DiagramEnv {
  return {
    renderMarkdown: (text) => <Markdown text={text} />,
    links: {
      describe: (uris) => api.describeLinks(uris),
      refusedLinks: (e) => e instanceof ApiError && e.code === "VALIDATION",
      onError: (e) => e instanceof AuthRequired && onAuthRequired(),
      href: linkHref,
      follow: followLink,
    },
  };
}

interface Props {
  /** The doc's id and version: the diagram is redrawn only when they change, not on every live tick. */
  docKey: string;
  document: DiagramDocument;
  /** The route's `section`: `node=<id>` or `edge=<id>` from a deep link selects and centres that part. */
  section: string | undefined;
  /** Keeps the URL a deep link to what is selected (replaced in place, no history entry per click). */
  onSection: (section: string | undefined) => void;
  onAuthRequired: () => void;
}

/** A diagram doc in Docs (diagram.md §6): the read-only canvas with its inspector. Loaded lazily, with React Flow. */
export default function DiagramDoc({ docKey, document, section, onSection, onAuthRequired }: Props) {
  const doc = useMemo(() => document, [docKey]);
  const env = useMemo(() => diagramEnv(onAuthRequired), [onAuthRequired]);
  const focus = useMemo(() => selectionOfFragment(section), [section]);
  // Counts navigations (each hashchange; a click on the canvas replaces the URL without one), so a
  // link followed again to the node already in the URL centres it again.
  const [navigations, setNavigations] = useState(0);
  useEffect(() => {
    const onHash = () => setNavigations((n) => n + 1);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const select = (sel: DiagramSelection | null) => onSection(fragmentOfSelection(sel) ?? undefined);
  return <DiagramViewer doc={doc} env={env} focus={focus} focusSeq={navigations} onSelect={select} />;
}
