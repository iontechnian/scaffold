/** How the sandbox reaches the scaffold server the CLI is signed in to. */
export interface TrackerUrl {
  /** The server's base URL as seen from inside the container. */
  base: string;
  /** The host and port the firewall opens. */
  host: string;
  port: number;
  /** Whether the container needs `host.docker.internal` (a server on this host's loopback). */
  hostGateway: boolean;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0"]);

/**
 * The profile's URL from inside the sandbox: a server on this machine's loopback is
 * `host.docker.internal` there (Docker Desktop forwards it to the host's loopback; on Linux the
 * launcher maps it to the host gateway), anything else is used as it is.
 */
export function trackerUrl(profileUrl: string): TrackerUrl {
  const url = new URL(profileUrl);
  const hostGateway = LOOPBACK.has(url.hostname);
  if (hostGateway) url.hostname = "host.docker.internal";
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  return { base: url.toString().replace(/\/+$/, ""), host: url.hostname, port, hostGateway };
}
