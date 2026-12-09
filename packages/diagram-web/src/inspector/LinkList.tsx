import { useEffect, useState, type MouseEvent } from "react";
import type { DiagramEnv, LinkInfo } from "../env.js";
import { describeLinks } from "./describe-links.js";

/**
 * A node's or edge's links, titled by what they point at and opened through the app's link table:
 * tasks, docs and the rest open in the app, web links in a new tab, file paths show as text. While
 * editing, each has a remove button (`onRemove`).
 */
export function LinkList({ uris, env, onRemove }: { uris: readonly string[]; env: DiagramEnv; onRemove?: (index: number) => void }) {
  const [info, setInfo] = useState<Record<string, LinkInfo>>({});
  const key = uris.join("\n");
  useEffect(() => {
    let live = true;
    setInfo({});
    describeLinks(env.links, uris).then(
      (d) => live && setInfo(d),
      (e: unknown) => live && env.links.onError?.(e),
    );
    return () => {
      live = false;
    };
  }, [key]);

  if (!uris.length) return null;
  return (
    <section className="dg-links">
      <h4>Links</h4>
      <ul>
        {uris.map((uri, i) => (
          // The schema doesn't dedupe links, so the same URI may be listed twice.
          <li key={`${i}:${uri}`}>
            <LinkItem uri={uri} info={info[uri]} env={env} />
            {onRemove && (
              <button className="dg-remove" onClick={() => onRemove(i)} aria-label={`Remove the link ${uri}`} title="Remove this link">
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinkItem({ uri, info, env }: { uri: string; info: LinkInfo | undefined; env: DiagramEnv }) {
  const title = info?.title ?? null;
  const body = (
    <>
      <span className="dg-link-title">{title ?? uri}</span>
      {title && <code className="dg-link-uri">{uri}</code>}
      {info?.exists === false && <span className="dg-link-missing">missing</span>}
    </>
  );
  const target = openTarget(uri, info, env);
  const href = env.links.href(target);
  if (href) {
    const open = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (env.links.follow(target)) e.preventDefault();
    };
    return (
      <a href={href} onClick={open} title={uri}>
        {body}
      </a>
    );
  }
  if (/^https?:\/\//i.test(uri)) {
    return (
      <a href={uri} target="_blank" rel="noopener noreferrer" title={uri}>
        {body}
      </a>
    );
  }
  return <span className="dg-link-text">{body}</span>;
}

/**
 * The link to open for `uri`: itself, or, when the app can't open it as stored, its readable form from
 * the server's description (a diagram stores links stable, and `github-pr://ghp_...` has no screen
 * without the server, while `github-pr://owner/repo/42` opens on GitHub).
 */
export function openTarget(uri: string, info: LinkInfo | undefined, env: DiagramEnv): string {
  return env.links.href(uri) || !info?.readable ? uri : info.readable;
}
