import { useEffect, useState } from "react";
import { api, AuthRequired, type AssetDTO } from "../../api";
import { AssetView } from "./AssetView";

/** A stored file opened from an `asset://` link: its title, link and viewer. */
export function AssetPage({ id, tick, onAuthRequired }: { id: string; tick: number; onAuthRequired: () => void }) {
  const [asset, setAsset] = useState<AssetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.asset(id).then(
      (a) => live && (setAsset(a), setError(null)),
      (e) => live && (e instanceof AuthRequired ? onAuthRequired() : setError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e))),
    );
    return () => {
      live = false;
    };
  }, [id, tick]);
  if (error) return <div className="banner error">{error}</div>;
  if (!asset || asset.id !== id) return <div className="muted doc-loading">Loading…</div>;
  return (
    <article className="doc-view">
      <header className="doc-head">
        <h1>{asset.title ?? asset.filename}</h1>
        <div className="doc-meta muted small">
          <code title="Link to this file">{asset.uri}</code>
          <span>Added by {asset.created_by}</span>
        </div>
      </header>
      <AssetView asset={asset} />
    </article>
  );
}
