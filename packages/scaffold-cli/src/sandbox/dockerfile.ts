import { copyFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError } from "../api/api-error.js";
import type { ToolchainPlan } from "./toolchain.js";

/** The image's scripts, shipped with the CLI in `image/` (the firewall, the entrypoint, bootstrap). */
export const IMAGE_DIR = fileURLToPath(new URL("../../image/", import.meta.url));
export const IMAGE_SCRIPTS = ["init-firewall.sh", "entrypoint.sh", "bootstrap.sh"] as const;

/** What the entrypoint and the firewall need whatever the toolchain says. */
const BASE_APT = ["ca-certificates", "curl", "dnsutils", "git", "iproute2", "ipset", "iptables", "jq", "less", "procps", "sudo"];

const IMAGE_REF = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,199}$/;

/**
 * The sandbox's Dockerfile, from its definition's `image` (a Debian-based image) and toolchain:
 * what sandbox/Dockerfile did for scaffold's own sandbox, for any definition.
 */
export function renderDockerfile(image: string | null, plan: ToolchainPlan): string {
  if (!image) throw new ApiError("VALIDATION", "The definition has no image.", 'Set "image" (a Debian-based image such as node:26-bookworm) and store it with `scaffold sandbox apply --file <definition>.json`.');
  if (!IMAGE_REF.test(image)) throw new ApiError("VALIDATION", `The definition's image "${image}" isn't an image reference.`, 'Use one such as "node:26-bookworm".');
  const apt = [...new Set([...BASE_APT, ...plan.apt])];
  const lines = [
    "# Made by `scaffold sandbox up` from a sandbox definition (docs/sandbox.md). Don't edit: it is written again at every build.",
    `FROM ${image}`,
    "",
    `RUN apt-get update && apt-get install -y --no-install-recommends ${apt.join(" ")} \\`,
    "  && rm -rf /var/lib/apt/lists/*",
    "RUN id -u node >/dev/null 2>&1 || useradd -m -s /bin/bash node",
  ];
  if (plan.gh)
    lines.push(
      "",
      "# GitHub CLI, from GitHub's apt repository.",
      "RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \\",
      '  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \\',
      "       > /etc/apt/sources.list.d/github-cli.list \\",
      "  && apt-get update && apt-get install -y --no-install-recommends gh \\",
      "  && rm -rf /var/lib/apt/lists/*",
    );
  if (plan.npm.length) lines.push("", `RUN npm install -g ${plan.npm.join(" ")} && rm -rf /root/.npm`);
  if (plan.playwright)
    lines.push(
      "",
      "# Chromium and its system libraries for Playwright, in a shared path the node user owns, so a",
      "# repo's own Playwright version can install its build there too (bootstrap.sh).",
      "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright",
      "RUN npx -y playwright@latest install --with-deps chromium \\",
      "  && chown -R node:node /ms-playwright \\",
      "  && rm -rf /var/lib/apt/lists/* /root/.npm",
    );
  lines.push(
    "",
    "# The firewall script runs as root at start, and the node user may re-run it (it only re-applies",
    "# the allowlist written at start; it takes no input from the caller).",
    `COPY --chmod=755 ${IMAGE_SCRIPTS.join(" ")} /usr/local/bin/`,
    "RUN echo 'node ALL=(root) NOPASSWD: /usr/local/bin/init-firewall.sh' > /etc/sudoers.d/firewall \\",
    "  && chmod 0440 /etc/sudoers.d/firewall \\",
    "  && mkdir -p /workspace /home/node/.claude /home/node/.local/state && chown -R node:node /workspace /home/node/.claude /home/node/.local",
    "",
    "ENV SANDBOX=1 \\",
    "    CLAUDE_CONFIG_DIR=/home/node/.claude \\",
    "    NPM_CONFIG_UPDATE_NOTIFIER=false \\",
    "    STORYBOOK_DISABLE_TELEMETRY=1",
    "WORKDIR /workspace",
    'ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]',
    "",
  );
  return lines.join("\n");
}

/** A temporary build context: the Dockerfile and the image's scripts. The caller removes it. */
export async function writeBuildContext(dockerfile: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "scaffold-sandbox-"));
  await writeFile(join(dir, "Dockerfile"), dockerfile);
  for (const f of IMAGE_SCRIPTS) await copyFile(join(IMAGE_DIR, f), join(dir, f));
  return dir;
}
