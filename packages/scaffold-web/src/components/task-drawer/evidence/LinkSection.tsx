import type { MouseEvent } from "react";
import type { EvidenceSectionDTO } from "../../../api";
import { followLink, linkHref } from "../../../links";
import { Icon } from "../../../util";

type Link = Extract<EvidenceSectionDTO, { kind: "link" }>;

/**
 * A link section: its label (or the linked object's title, or the link itself), opened in the app for
 * the schemes it has screens for (task://, doc://, ...), in a new tab for http(s), and shown as text
 * otherwise (a file:// range). A link whose object is gone is struck through.
 */
export function LinkSection({ link }: { link: Link }) {
  const text = link.label ?? link.link_title ?? link.url;
  const inApp = linkHref(link.url);
  const web = /^https?:\/\//i.test(link.url);
  const open = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (followLink(link.url)) e.preventDefault();
  };
  return (
    <div className={`evidence-link ${link.missing ? "missing" : ""}`}>
      <Icon name="link" size={14} />
      {link.missing ? (
        <span title="The linked object no longer exists">{text}</span>
      ) : inApp ? (
        <a href={inApp} onClick={open}>
          {text}
        </a>
      ) : web ? (
        <a href={link.url} target="_blank" rel="noreferrer">
          {text}
        </a>
      ) : (
        <span>{text}</span>
      )}
      {text !== link.url && <code className="muted small truncate">{link.url}</code>}
    </div>
  );
}
