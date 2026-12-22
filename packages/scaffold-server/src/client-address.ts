import { getConnInfo } from "@hono/node-server/conninfo";
import { envName, readEnv } from "@scaffold/platform-core";
import type { Context } from "hono";
import { BlockList, isIP } from "node:net";

/**
 * The client's address for the sign-in throttle (PLAT-25), or null when the address limit shouldn't
 * apply (the username limit always does):
 * - the socket's peer is one of `SCAFFOLD_TRUSTED_PROXIES` (addresses or CIDR ranges, comma or space
 *   separated): the rightmost `X-Forwarded-For` entry that isn't a trusted proxy itself, the one the
 *   outermost trusted proxy saw; null when there is none, so the proxy's own address is never
 *   counted for everyone behind it;
 * - any other loopback, private or link-local peer: null. That is usually a gateway every client
 *   shares (Docker's port forwarding, a proxy that isn't named), and counting it would let 20 typos
 *   lock everyone out; its `X-Forwarded-For` isn't trusted either, since anyone on the network can
 *   write one;
 * - a public peer: its address, ignoring `X-Forwarded-For`.
 * Also null when there is no socket (tests calling the app without one).
 */
export function clientAddress(c: Context): string | null {
  let peer: string | null;
  try {
    peer = normalizeAddress(getConnInfo(c).remote.address);
  } catch {
    return null;
  }
  if (peer === null) return null;
  const trusted = trustedProxies();
  if (trusted.check(peer, family(peer))) {
    const hops = (c.req.header("x-forwarded-for") ?? "").split(",").map(normalizeAddress);
    for (let i = hops.length - 1; i >= 0; i--) {
      const hop = hops[i];
      if (hop == null) return null; // a malformed entry: what is left of it can't be trusted
      if (!trusted.check(hop, family(hop))) return hop;
    }
    return null;
  }
  return isLocal(peer) ? null : peer;
}

let parsed: { value: string; list: BlockList } | null = null;

/** `SCAFFOLD_TRUSTED_PROXIES` as a `BlockList`, parsed again only when it changes; throws on an invalid entry. */
export function trustedProxies(): BlockList {
  const value = readEnv("TRUSTED_PROXIES")?.trim() ?? "";
  if (parsed?.value === value) return parsed.list;
  const list = new BlockList();
  for (const entry of value.split(/[\s,]+/).filter(Boolean)) {
    const [address, prefix, extra] = entry.split("/");
    const ip = normalizeAddress(address);
    const bits = prefix === undefined ? null : Number(prefix);
    const max = ip && family(ip) === "ipv4" ? 32 : 128;
    if (!ip || extra !== undefined || (bits !== null && !(Number.isInteger(bits) && bits >= 0 && bits <= max))) {
      throw new Error(`${envName("TRUSTED_PROXIES")} has an invalid entry "${entry}": give IP addresses or CIDR ranges (e.g. 172.18.0.0/16), separated by commas.`);
    }
    if (bits === null) list.addAddress(ip, family(ip));
    else list.addSubnet(ip, bits, family(ip));
  }
  parsed = { value, list };
  return list;
}

/**
 * An address as compared and stored: trimmed, lowercased, without IPv4-mapped IPv6's prefix, the
 * brackets of `[v6]:port` or the port of `v4:port` (some proxies send those); null when it isn't one.
 */
export function normalizeAddress(address: string | undefined): string | null {
  let a = address?.trim().toLowerCase() ?? "";
  const bracketed = a.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) a = bracketed[1]!;
  a = a.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  return a && isIP(a) ? a : null;
}

const family = (address: string) => (isIP(address) === 4 ? "ipv4" : "ipv6");

/** Loopback, private (RFC 1918, IPv6 unique local) or link-local. */
export function isLocal(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number) as [number, number];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return address === "::1" || /^f[cd]/.test(address) || /^fe[89ab]/.test(address);
}
