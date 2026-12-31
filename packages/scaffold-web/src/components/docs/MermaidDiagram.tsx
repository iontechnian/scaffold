import { useEffect, useMemo, useRef, useState } from "react";
import { useColorScheme } from "../../hooks/useColorScheme";
import { cachedMermaid, renderMermaid, withId, type MermaidResult, type MermaidTheme } from "../../mermaid-blocks";

/** How long a changed source waits before it is drawn (typing in the editor). */
const DEBOUNCE_MS = 300;

interface Props {
  source: string;
  /**
   * `reading`: the page's block, its source shown until drawn and above an error. `preview`: under
   * the source the live preview is editing, only the diagram or the error.
   */
  variant: "reading" | "preview";
  /** The theme to draw with; the app's (the system's) when absent. */
  theme?: MermaidTheme;
}

/**
 * A ```` ```mermaid ```` block drawn by the lazily loaded library (mermaid-blocks.ts, D101). A
 * drawing already made shows at once; a changed source keeps the last drawing until its own is
 * ready, debounced. Mermaid's message on a bad diagram shows under the source, never its error
 * drawing; a failure to load the library is thrown, for `EmbedBoundary` to fall back to the source.
 */
export function MermaidDiagram({ source, variant, theme }: Props) {
  const system = useColorScheme();
  const scheme = theme ?? system;
  const [result, setResult] = useState<MermaidResult | undefined>(() => cachedMermaid(source, scheme));
  const [failure, setFailure] = useState<unknown>(null);
  const drawn = useRef(false);

  useEffect(() => {
    const hit = cachedMermaid(source, scheme);
    if (hit) {
      setResult(hit);
      return;
    }
    let live = true;
    const timer = setTimeout(
      () =>
        renderMermaid(source, scheme).then(
          (r) => live && setResult(r),
          (e: unknown) => live && setFailure(e ?? new Error("Mermaid failed")),
        ),
      drawn.current ? DEBOUNCE_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, scheme]);
  if (failure) throw failure;
  if (result) drawn.current = true;

  const code = variant === "reading" ? <pre className="mermaid-source"><code>{source}</code></pre> : null;
  if (!result) return code ?? <div className="mermaid-pending muted">Drawing…</div>;
  if ("error" in result) {
    return (
      <div className="mermaid-failed">
        {code}
        <pre className="mermaid-error" role="alert">{result.error}</pre>
      </div>
    );
  }
  return <MermaidSvg svg={result.svg} />;
}

/** The drawing, with ids of its own, inserted once per drawing (it comes from Mermaid's strict, inert output). */
function MermaidSvg({ svg }: { svg: string }) {
  const html = useMemo(() => withId(svg), [svg]);
  return <div className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: html }} />;
}
