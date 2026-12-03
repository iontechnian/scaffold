import { createHmac, timingSafeEqual } from "node:crypto";

/** How long a signed content URL stays valid at least: long enough for a page view and video seeking. */
export const CONTENT_URL_TTL_SECONDS = 60 * 60;
/**
 * Expiries are rounded up to this step, so every read of an asset within the same ten minutes gets
 * the same URL and the browser's cache keeps working; a URL is valid for 60 to 70 minutes.
 */
const EXPIRY_STEP_SECONDS = 10 * 60;

/** An asset's content path, as docs-core's `content_url` has it: `/api/assets/ast_.../content`. */
export const CONTENT_PATH = /^\/api\/assets\/(ast_[0-9a-z]+)\/content$/;

/** What a content URL's `t` says about a request for that asset. */
export type ContentSignature = "valid" | "expired" | "invalid";

/**
 * Short-lived signed content URLs (decisions.md D41): the web app loads asset bytes in `<img>` and
 * `<video>`, which can't send the bearer token, so the server adds `?t=<expiry>.<hmac>` to every
 * `content_url` it serves over /api (`sign-content-urls.ts`), and the auth middleware lets a GET or
 * HEAD of that one asset's content through while the signature is valid (`auth.ts`).
 *
 * The MAC is HMAC-SHA256 over `<asset id>.<expiry>` (unix seconds) with the server's key
 * (`content-url-key.ts`), base64url-encoded; the key never leaves the server.
 */
export class ContentUrlSigner {
  constructor(
    private readonly key: Uint8Array,
    private readonly now: () => number = Date.now,
  ) {}

  /** `t` for an asset: `<expiry>.<mac>`, valid until the expiry. */
  token(assetId: string): string {
    const nowSeconds = Math.floor(this.now() / 1000);
    const expires = Math.ceil((nowSeconds + CONTENT_URL_TTL_SECONDS) / EXPIRY_STEP_SECONDS) * EXPIRY_STEP_SECONDS;
    return `${expires}.${this.mac(assetId, expires)}`;
  }

  /** A content path with its signature added; anything that isn't an asset's content path is returned as given. */
  signPath(path: string): string {
    const m = CONTENT_PATH.exec(path);
    return m ? `${path}?t=${this.token(m[1]!)}` : path;
  }

  /** Whether `t` is a signature for this asset's content that hasn't expired. */
  verify(assetId: string, t: string): ContentSignature {
    const m = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(t);
    if (!m) return "invalid";
    const expires = Number(m[1]);
    const given = Buffer.from(m[2]!, "base64url");
    const expected = Buffer.from(this.mac(assetId, expires), "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return "invalid";
    return expires * 1000 > this.now() ? "valid" : "expired";
  }

  private mac(assetId: string, expires: number): string {
    return createHmac("sha256", this.key).update(`${assetId}.${expires}`).digest("base64url");
  }
}
