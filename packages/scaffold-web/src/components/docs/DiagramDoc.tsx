import { DiagramViewer, fragmentOfSelection, selectionOfFragment, type DiagramDocument, type DiagramEnv, type DiagramSelection } from "@scaffold/diagram-web";
import { useMemo } from "react";
import { api } from "../../api";
import { followLink, linkHref } from "../../links";
import { Markdown } from "../../util";

/** What the canvas uses from the app: its markdown, the link table and the API's link descriptions. */
const env: DiagramEnv = {
  renderMarkdown: (text) => <Markdown text={text} />,
  links: { describe: (uris) => api.describeLinks(uris), href: linkHref, follow: followLink },
};

interface Props {
  /** The doc's id and version: the diagram is redrawn only when they change, not on every live tick. */
  docKey: string;
  document: DiagramDocument;
  /** The route's `section`: `node=<id>` or `edge=<id>` from a deep link selects and centres that part. */
  section: string | undefined;
  /** Keeps the URL a deep link to what is selected (replaced in place, no history entry per click). */
  onSection: (section: string | undefined) => void;
}

/** A diagram doc in Docs (diagram.md §6): the read-only canvas with its inspector. Loaded lazily, with React Flow. */
export default function DiagramDoc({ docKey, document, section, onSection }: Props) {
  const doc = useMemo(() => document, [docKey]);
  const focus = useMemo(() => selectionOfFragment(section), [section]);
  const select = (sel: DiagramSelection | null) => onSection(fragmentOfSelection(sel) ?? undefined);
  return <DiagramViewer doc={doc} env={env} focus={focus} onSelect={select} />;
}
