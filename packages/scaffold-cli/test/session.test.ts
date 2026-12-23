// `scaffold login | logout | whoami` and the profile in ~/.scaffold/cli.json (docs/suite/instance.md §4).
import { readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
beforeEach(async () => {
  h = await harness();
});
afterEach(async () => {
  await h.close();
});

const stored = () => JSON.parse(readFileSync(h.configFile, "utf8"));

describe("scaffold login", () => {
  it("checks a pasted token against the server and stores the profile readable by its owner only", async () => {
    const res = await h.run(["login", `${BASE}/`], { secrets: [`  ${h.rootToken}\n`] });
    expect(res.code).toBe(0);
    expect(res.prompts[0]).toContain(`Paste an access token for ${BASE}`);
    expect(res.out).toContain(`Signed in to ${BASE} as root (Root), human, admin. Saved as profile "default"`);
    expect(stored()).toEqual({ profiles: { default: { url: BASE, token: h.rootToken } } });
    if (process.platform !== "win32") expect(statSync(h.configFile).mode & 0o777).toBe(0o600);

    const who = await h.run(["whoami"]);
    expect(who.out).toBe(`root (Root), human, admin at ${BASE} (profile default)`);
  });

  it("refuses a token the server doesn't know, with its message and hint, and stores nothing", async () => {
    const res = await h.run(["login", BASE], { secrets: ["scf_not-a-token"] });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^UNAUTHORIZED: .+\n {2}\S/);
    expect(() => statSync(h.configFile)).toThrow();
  });

  it("keeps profiles side by side and picks one with --profile", async () => {
    await h.run(["login", BASE], { secrets: [h.rootToken] });
    await h.run(["login", BASE, "--profile", "mia"], { secrets: [h.memberToken] });
    expect(Object.keys(stored().profiles)).toEqual(["default", "mia"]);
    expect((await h.run(["whoami", "--profile", "mia"])).out).toContain("mia, human, member");
    expect((await h.run(["whoami"])).out).toContain("root (Root), human, admin");
    const missing = await h.run(["whoami", "--profile", "nope"]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('NOT_FOUND: No profile "nope"');
    expect(missing.err).toContain("scaffold login <url> --profile nope");
  });

  it("notes that an agent's token can't manage tokens or users", async () => {
    const agent = (await h.svc.services.tokens.createToken({ actor: "root-claude", kind: "agent", owner: "root" })).token;
    const res = await h.run(["login", BASE], { secrets: [agent] });
    expect(res.code).toBe(0);
    expect(res.out).toContain("this is an agent's token");
  });

  it("rejects a URL that isn't http or https", async () => {
    const res = await h.run(["login", "ftp://scaffold.test"], { secrets: [h.rootToken] });
    expect(res.code).toBe(1);
    expect(res.err).toContain("isn't an http or https URL");
    expect(res.prompts).toEqual([]);
  });
});

describe("SCAFFOLD_URL and SCAFFOLD_TOKEN", () => {
  it("need no profile when both are set, and SCAFFOLD_TOKEN overrides a stored token for the stored URL", async () => {
    const env = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken };
    expect((await h.run(["whoami"], { env })).out).toBe(`mia, human, member at ${BASE} (URL from SCAFFOLD_URL, token from SCAFFOLD_TOKEN)`);
    await h.run(["login", BASE], { secrets: [h.rootToken] });
    expect((await h.run(["whoami"], { env: { SCAFFOLD_TOKEN: h.memberToken } })).out).toBe(`mia, human, member at ${BASE} (URL from profile default, token from SCAFFOLD_TOKEN)`);
  });

  it("never send a stored token to another server named by SCAFFOLD_URL alone", async () => {
    await h.run(["login", BASE], { secrets: [h.rootToken] });
    const sent: string[] = [];
    const watch = async (url: string, init: Parameters<typeof h.fetch>[1]) => {
      sent.push(`${url} ${init.headers.Authorization ?? ""}`);
      return h.fetch(url, init);
    };
    const other = await h.run(["whoami"], { env: { SCAFFOLD_URL: "https://other.example" }, fetch: watch });
    expect(other.code).toBe(1);
    expect(other.err).toContain("VALIDATION: SCAFFOLD_URL (https://other.example) isn't profile default's server (http://scaffold.test), so its token isn't sent there.");
    expect(other.err).toContain("Set SCAFFOLD_TOKEN too");
    expect(sent).toEqual([]);
    // The profile's own URL (as typed, with a trailing slash) still uses its token.
    expect((await h.run(["whoami"], { env: { SCAFFOLD_URL: `${BASE}/` } })).out).toBe(`root (Root), human, admin at ${BASE} (URL from SCAFFOLD_URL, token from profile default)`);
    expect((await h.run(["whoami"], { env: { SCAFFOLD_URL: "https://other.example", SCAFFOLD_TOKEN: h.memberToken }, fetch: watch })).code).toBe(0);
    expect(sent).toEqual([`https://other.example/api/session Bearer ${h.memberToken}`]);
  });

  it("say how to sign in when there is neither", async () => {
    const res = await h.run(["token", "list"]);
    expect(res.code).toBe(1);
    expect(res.err).toBe("UNAUTHORIZED: Not signed in to a scaffold server.\n  Run `scaffold login <url>` and paste a token, or set SCAFFOLD_URL and SCAFFOLD_TOKEN.");
  });
});

describe("scaffold logout", () => {
  it("forgets the profile, leaving the others", async () => {
    await h.run(["login", BASE], { secrets: [h.rootToken] });
    await h.run(["login", BASE, "--profile", "mia"], { secrets: [h.memberToken] });
    const res = await h.run(["logout"]);
    expect(res.code).toBe(0);
    expect(res.out).toContain('Forgot profile "default"');
    expect(stored().profiles).toEqual({ mia: { url: BASE, token: h.memberToken } });
    expect((await h.run(["whoami"])).code).toBe(1);
    expect((await h.run(["logout"])).err).toContain('NOT_FOUND: No profile "default"');
  });
});

describe("errors and usage", () => {
  it("says when the server can't be reached", async () => {
    const res = await h.run(["whoami"], {
      env: { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken },
      fetch: async () => {
        throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      },
    });
    expect(res.code).toBe(1);
    expect(res.err).toBe(`UNREACHABLE: Can't reach ${BASE}: ECONNREFUSED.\n  Check the URL (\`scaffold whoami\` names the profile in use) and that the server is running.`);
  });

  it("prints the usage for no command, and exits 2 for an unknown one or option", async () => {
    expect((await h.run([])).out).toContain("scaffold login <url>");
    expect((await h.run(["frobnicate"])).code).toBe(2);
    expect((await h.run(["whoami", "--nope"])).code).toBe(2);
  });

  it("passes `scaffold server ...` to scaffold-server untouched", async () => {
    const res = await h.run(["server", "init", "--admin", "alice", "--json"]);
    expect(res.code).toBe(0);
    expect(res.serverArgs).toEqual([["init", "--admin", "alice", "--json"]]);
  });
});
