import { describe, expect, it, vi } from "vitest";
import { describeLinks } from "../src/inspector/describe-links";

const info = (title: string) => ({ title, exists: true, kind: "task" });

class Refused extends Error {}
class SignedOut extends Error {}

/** A server that refuses any batch holding `bad://x`, and every request once signed out. */
function server(signedOut = false) {
  const describe = vi.fn(async (uris: readonly string[]) => {
    if (signedOut) throw new SignedOut("Sign in required.");
    if (uris.includes("bad://x")) throw new Refused("Unknown link scheme");
    return Object.fromEntries(uris.map((u) => [u, info(u.toUpperCase())]));
  });
  return { describe, href: () => null, follow: () => false, refusedLinks: (e: unknown) => e instanceof Refused };
}

describe("describeLinks", () => {
  it("asks for every link at once", async () => {
    const links = server();
    const out = await describeLinks(links, ["task://a", "task://b"]);
    expect(links.describe).toHaveBeenCalledTimes(1);
    expect(out["task://b"]?.title).toBe("TASK://B");
    expect(await describeLinks(links, [])).toEqual({});
  });

  it("falls back to one link at a time when the server refuses a link, so one bad link doesn't hide the others' titles", async () => {
    const links = server();
    expect(await describeLinks(links, ["task://a", "bad://x"])).toEqual({ "task://a": info("TASK://A") });
    expect(links.describe).toHaveBeenCalledTimes(3);
    expect(await describeLinks(links, ["bad://x"])).toEqual({});
    expect(links.describe).toHaveBeenCalledTimes(4);
  });

  it("passes any other failure on (e.g. signed out) without asking once per link", async () => {
    const links = server(true);
    await expect(describeLinks(links, ["task://a", "task://b", "task://c"])).rejects.toBeInstanceOf(SignedOut);
    expect(links.describe).toHaveBeenCalledTimes(1);
  });

  it("doesn't retry link by link when the app can't tell a refused link from other failures", async () => {
    const { refusedLinks: _, ...links } = server();
    await expect(describeLinks(links, ["task://a", "bad://x"])).rejects.toBeInstanceOf(Refused);
    expect(links.describe).toHaveBeenCalledTimes(1);
  });
});
