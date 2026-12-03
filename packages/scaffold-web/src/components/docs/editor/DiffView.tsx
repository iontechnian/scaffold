import { withContext, type DiffLine } from "./line-diff";

/** A line diff with unchanged stretches folded, `-` lines removed and `+` lines added. */
export function DiffView({ diff }: { diff: DiffLine[] }) {
  const lines = withContext(diff);
  if (!lines.some((l) => l.op === "-" || l.op === "+")) return <p className="muted small">The text is the same.</p>;
  return (
    <pre className="diff">
      {lines.map((l, i) =>
        l.op === "skip" ? (
          <div key={i} className="diff-skip">
            ⋯ {l.count} unchanged line{l.count === 1 ? "" : "s"}
          </div>
        ) : (
          <div key={i} className={`diff-line ${l.op === "+" ? "add" : l.op === "-" ? "del" : ""}`}>
            <span className="diff-op">{l.op}</span>
            {l.text || " "}
          </div>
        ),
      )}
    </pre>
  );
}
