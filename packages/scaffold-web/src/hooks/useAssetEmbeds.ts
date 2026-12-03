import { useEffect, type RefObject } from "react";
import { api, AuthRequired, type AssetDTO } from "../api";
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

/** Caches an asset just read or uploaded, so a page embedding it shows it without another request. */
export function rememberAsset(asset: AssetDTO) {
  cache.set(asset.id, { asset, at: Date.now() });
}

/** An embedded asset that can't be shown: its alt text and why, in place of the image. */
function missing(img: HTMLImageElement, why: string) {
  img.replaceWith(Object.assign(document.createElement("span"), { className: "asset-missing", textContent: `${img.alt || "file"} (${why})`, title: why }));
}

/** What an embedded asset becomes: the image itself, a video player, or a link to the asset's viewer. */
function embed(img: HTMLImageElement, asset: AssetDTO | null) {
  if (!asset || asset.status !== "ready") {
    missing(img, !asset ? "missing" : asset.status === "pending" ? "uploading" : "upload failed");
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
 * bearer token. Runs again when the rendered `html` changes. If the read fails, each image says so
 * in place; a 401 is rethrown unhandled, which App turns into the sign-in screen.
 */
export function useAssetEmbeds(container: RefObject<HTMLElement | null>, html: string) {
  useEffect(() => {
    const imgs = [...(container.current?.querySelectorAll<HTMLImageElement>("img[data-asset]:not([src])") ?? [])];
    if (!imgs.length) return;
    let live = true;
    loadAssets(imgs.map((img) => img.dataset.asset!)).then(
      (assets) => live && imgs.forEach((img) => embed(img, assets.get(img.dataset.asset!) ?? null)),
      (e: unknown) => {
        if (!live) return;
        imgs.forEach((img) => missing(img, e instanceof AuthRequired ? "sign in to see it" : `couldn't load: ${(e as Error)?.message ?? e}`));
        if (e instanceof AuthRequired) throw e;
      },
    );
    return () => {
      live = false;
    };
  }, [container, html]);
}
