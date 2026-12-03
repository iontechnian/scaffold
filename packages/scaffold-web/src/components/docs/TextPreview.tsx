import { useEffect, useState } from "react";
import { Markdown } from "../../util";

/** The most of a text file shown inline; the rest is behind "Open original". */
const MAX_CHARS = 200_000;

/** A text file's content (plain text, JSON, markdown), fetched through its signed content URL. Markdown is rendered. */
export function TextPreview({ url, mediaType }: { url: string; mediaType: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setText(null);
    setError(null);
    fetch(url)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`The file couldn't be loaded (${res.status}).`))))
      .then(
        (t) => live && setText(t),
        (e) => live && setError(String(e.message ?? e)),
      );
    return () => {
      live = false;
    };
  }, [url]);
  if (error) return <div className="banner error">{error}</div>;
  if (text === null) return <div className="muted">Loading…</div>;
  const shown = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
  const cut = shown.length < text.length && <div className="muted small">Showing the first {MAX_CHARS.toLocaleString()} characters.</div>;
  if (mediaType === "text/markdown") return (
      <>
        <Markdown text={shown} className="doc-md" />
        {cut}
      </>
    );
  const pretty = mediaType === "application/json" && shown === text ? tryFormat(text) : shown;
  return (
    <>
      <pre className="asset-text">{pretty}</pre>
      {cut}
    </>
  );
}

function tryFormat(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}
