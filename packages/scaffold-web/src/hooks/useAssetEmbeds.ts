import { useEffect, type RefObject } from "react";
import { api, type AssetDTO } from "../api";
import { linkHref } from "../links";

/** Signed content URLs last 60 to 70 minutes (decisions.md D41); reuse a read for half an hour. */
const FRESH_MS = 30 * 60 * 1000;
const cache = new Map<string, { asset: AssetDTO | null; at: number }>();

/** The assets with these ids (null for one that doesn't exist), from the cache or one request. */
export async function loadAssets(ids: readonly string[]): Promise<Map<string, AssetDTO | null>> {
  const now = Date.now();
  const stale = [...new Set(ids)].filter((id) => !(cache.get(id) && now - cache.get(id)!.at < FRESH_MS));
  for (let i = 0; i < stale.length; i += 100) {
    const part = stale.slice(i, i + 100);
    const { assets } = await api.assets(part);
    const found = new Map(assets.map((a) => [a.id, a]));
    for (const id of part) cache.set(id, { asset: found.get(id) ?? null, at: now });
  }
  return new Map(ids.map((id) => [id, cache.get(id)?.asset ?? null]));
}

/** What an embedded asset becomes: the image itself, a video player, or a link to the asset's viewer. */
function embed(img: HTMLImageElement, asset: AssetDTO | null) {
  if (!asset || asset.status !== "ready") {
    img.replaceWith(Object.assign(document.createElement("span"), { className: "asset-missing", textContent: `${img.alt || "file"} (${!asset ? "missing" : asset.status === "pending" ? "uploading" : "upload failed"})` }));
  } else if (asset.media_type.startsWith("image/")) {
    // Its size first, so the page doesn't jump when the bytes arrive.
    if (asset.width && asset.height) Object.assign(img, { width: asset.width, height: asset.height });
    img.src = asset.content_url;
  } else if (asset.media_type.startsWith("video/")) {
    img.replaceWith(Object.assign(document.createElement("video"), { src: asset.content_url, controls: true, preload: "metadata", title: img.alt }));
  } else {
    const a = Object.assign(document.createElement("a"), { href: linkHref(asset.uri) ?? asset.content_url, textContent: img.alt || asset.title || asset.filename });
    a.setAttribute("data-link", asset.uri);
    img.replaceWith(a);
  }
}

/**
 * Fills in the assets a rendered markdown block embeds (`<img data-asset>`, see markdown-links.ts):
 * reads them in one request and gives each its signed content URL, so images load without the
 * bearer token. Runs again when the rendered `html` changes.
 */
export function useAssetEmbeds(container: RefObject<HTMLElement | null>, html: string) {
  useEffect(() => {
    const imgs = [...(container.current?.querySelectorAll<HTMLImageElement>("img[data-asset]:not([src])") ?? [])];
    if (!imgs.length) return;
    let live = true;
    loadAssets(imgs.map((img) => img.dataset.asset!)).then(
      (assets) => live && imgs.forEach((img) => embed(img, assets.get(img.dataset.asset!) ?? null)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [container, html]);
}
