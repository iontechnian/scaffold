import type { AssetDTO } from "../../api";
import { Icon } from "../../util";
import { TextPreview } from "./TextPreview";

const TEXT = new Set(["text/plain", "text/markdown", "application/json"]);

export function formatSize(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * One stored file, shown by its media type: images inline, video in a player that can seek, PDF in
 * the browser's own viewer, text as text. Loads through the asset's signed `content_url` (decisions.md
 * D41), so it needs no token. Used by file docs and `asset://` links, and meant for attachments too.
 */
export function AssetView({ asset, compact }: { asset: AssetDTO; compact?: boolean }) {
  const name = asset.title ?? asset.filename;
  const meta = [asset.filename, asset.media_type, formatSize(asset.size_bytes), asset.width && asset.height ? `${asset.width}×${asset.height}` : ""].filter(Boolean).join(" · ");
  return (
    <figure className={`asset-view ${compact ? "compact" : ""}`}>
      <div className="asset-body">{body(asset, name)}</div>
      <figcaption className="asset-meta">
        <span className="truncate">{meta}</span>
        {asset.status === "ready" && (
          <a className="link small" href={asset.content_url} target="_blank" rel="noreferrer">
            Open original
          </a>
        )}
      </figcaption>
    </figure>
  );
}

function body(asset: AssetDTO, name: string) {
  if (asset.status === "pending") return <div className="asset-placeholder">Uploading… the file shows here once its upload finishes.</div>;
  if (asset.status !== "ready") return <div className="asset-placeholder">The upload expired before the file was sent; this file is empty.</div>;
  const type = asset.media_type;
  if (type.startsWith("image/")) return <img src={asset.content_url} alt={name} width={asset.width ?? undefined} height={asset.height ?? undefined} />;
  if (type.startsWith("video/")) return <video src={asset.content_url} controls preload="metadata" title={name} />;
  if (type === "application/pdf") return <iframe className="asset-pdf" src={asset.content_url} title={name} />;
  if (TEXT.has(type)) return <TextPreview url={asset.content_url} mediaType={type} />;
  return (
    <a className="btn" href={asset.content_url} download={asset.filename}>
      <Icon name="down" size={14} /> Download {asset.filename}
    </a>
  );
}
