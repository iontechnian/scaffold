import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { isIP } from "node:net";

/**
 * The client's address for the sign-in throttle (PLAT-25): the socket's peer, or, when that peer is
 * a loopback or private address (a reverse proxy on the same host or network, Docker's included),
 * the last address in `X-Forwarded-For`, the one that proxy appended. A public peer's header is
 * ignored, since a client that reaches the server directly could write any address there. Null when
 * there is no socket (tests calling the app directly) and no usable header.
 */
export function clientAddress(c: Context): string | null {
  let peer: string | null = null;
  try {
    peer = normalize(getConnInfo(c).remote.address);
  } catch {
    peer = null;
  }
  if (peer === null || isLocal(peer)) {
    const forwarded = normalize(c.req.header("x-forwarded-for")?.split(",").at(-1));
    if (forwarded !== null) return forwarded;
  }
  return peer;
}

/** An address without IPv4-mapped IPv6's prefix, lowercased; null when it isn't an IP address. */
function normalize(address: string | undefined): string | null {
  const a = address?.trim().toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  return a && isIP(a) ? a : null;
}

/** Loopback, private (RFC 1918, IPv6 unique local) or link-local. */
export function isLocal(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number) as [number, number];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return address === "::1" || /^f[cd]/.test(address) || /^fe[89ab]/.test(address);
}
