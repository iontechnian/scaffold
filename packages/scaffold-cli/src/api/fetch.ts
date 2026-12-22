/** The HTTP client the CLI needs: Node's own `fetch`, injectable so tests drive the server's routes in memory. */
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export const nodeFetch: Fetch = (url, init) => fetch(url, init);
