import { invalid } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { ASSET_ID, assetUri } from "../asset/asset-uri.js";
import type { AssetRepository } from "../asset/asset.repository.js";
import type { DocRepository } from "../doc/doc.repository.js";
import { DOC_ID, docStableUri } from "../doc/doc-uri.js";

/** What an attachment's target is, in its stable form, read from the stored link. */
export type StoredTarget = { type: "doc"; id: string } | { type: "asset"; id: string } | { type: "unknown" };

const STABLE_DOC = /^doc:\/\/[a-z][a-z0-9-]{1,19}\/(doc_[0-9a-z]+)$/;

/** Splits a stored (stable) target link: `doc://<key>/doc_...` or `asset://ast_...`. */
export function storedTarget(link: string): StoredTarget {
  const doc = STABLE_DOC.exec(link);
  if (doc) return { type: "doc", id: doc[1]! };
  const asset = link.startsWith("asset://") ? link.slice("asset://".length) : null;
  if (asset && ASSET_ID.test(asset)) return { type: "asset", id: asset };
  return { type: "unknown" };
}

const STORED_ID = /(?:^|\/)((?:doc|ast)_[0-9a-z]+)$/;

/**
 * The doc or asset id a target reference names, without looking it up: from a bare id or any id
 * form of a link (`asset://ast_...`, `doc://doc_...`, `doc://KEY/doc_...`); null for a slug form.
 * Lets `detach` find an attachment whose target no longer resolves, whatever id form it is given.
 */
export function targetIdOf(ref: string): string | null {
  return STORED_ID.exec(ref.trim().replace(/#.*$/, ""))?.[1] ?? null;
}

const TARGET_FORMS =
  'Attach a doc ("doc://arch/system-overview", "doc://arch/doc_..." or "doc_...") or an asset ("asset://ast_..." or "ast_..."); list_docs lists a collection\'s docs, create_asset stores a text file.';

/**
 * A target reference as stored: the doc's or asset's stable link. Takes any doc form Docs accepts
 * (a link, `arch/overview`, an id; no `#section`, no collection) or an asset link or id. Targets
 * are Docs' own objects, so they are resolved through Docs' repositories (NOT_FOUND with a hint).
 */
export async function stableTarget(db: Db, ref: string, docs: DocRepository, assets: AssetRepository): Promise<string> {
  const r = ref.trim();
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(r)?.[1]?.toLowerCase();
  if (scheme === "asset" || (!scheme && ASSET_ID.test(r))) {
    return assetUri((await assets.resolve(db, r)).id);
  }
  if (scheme === "doc" || (!scheme && (DOC_ID.test(r) || r.includes("/")))) {
    const { doc, collection } = await docs.resolve(db, r);
    return docStableUri(collection.key, doc.id);
  }
  throw invalid(`"${r}" can't be attached.`, TARGET_FORMS);
}
