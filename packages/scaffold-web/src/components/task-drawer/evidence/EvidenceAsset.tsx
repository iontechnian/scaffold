import type { EvidenceAssetDTO } from "../../../api";
import { assetLabel, assetState, PLACEHOLDER_TEXT } from "../../../task-evidence/evidence-assets";
import { Icon } from "../../../util";

interface Props {
  asset: EvidenceAssetDTO;
  /** Opens the image in the record's lightbox; images only (videos play where they are). */
  onOpen?: () => void;
}

/**
 * One screenshot or video of an evidence section: the image (a button that opens the lightbox), the
 * video with its own controls, or a placeholder while it's uploading or when it can't be shown. Loads
 * through the signed `content_url` the server put in the response (decisions.md D41), so a pending
 * upload turns into the image on the drawer's next live read.
 */
export function EvidenceAsset({ asset, onOpen }: Props) {
  const state = assetState(asset);
  const label = assetLabel(asset);
  const ratio = asset.width && asset.height ? `${asset.width} / ${asset.height}` : undefined;
  let body;
  if (state === "image")
    body = (
      <button className="evidence-thumb" onClick={onOpen} title={`${label} (click to enlarge)`}>
        <img src={asset.content_url!} alt={label} width={asset.width ?? undefined} height={asset.height ?? undefined} loading="lazy" />
      </button>
    );
  else if (state === "video") body = <video className="evidence-video" src={asset.content_url!} controls preload="metadata" title={label} />;
  else if (state === "file")
    body = (
      <a className="evidence-placeholder" href={asset.content_url!} target="_blank" rel="noreferrer">
        <Icon name="doc" size={18} /> {asset.filename ?? label}
      </a>
    );
  else
    body = (
      <div className={`evidence-placeholder ${state}`} style={{ aspectRatio: ratio }} title={asset.asset}>
        {state === "pending" ? <span className="spinner" /> : <Icon name="image" size={18} />}
        <span>{PLACEHOLDER_TEXT[state]}</span>
      </div>
    );
  return (
    <figure className="evidence-asset">
      {body}
      {asset.caption && <figcaption>{asset.caption}</figcaption>}
    </figure>
  );
}
