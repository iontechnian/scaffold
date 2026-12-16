# Sandbox for autonomous development of scaffold: Node, git, GitHub CLI, Claude Code and Chromium
# for Playwright, behind an outbound firewall. See docs/sandbox.md. Built by sandbox/compose.yaml.
ARG NODE_VERSION=26
FROM node:${NODE_VERSION}-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl dnsutils git iproute2 ipset iptables jq less procps sudo \
      python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# GitHub CLI, from GitHub's apt repository.
RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
       > /etc/apt/sources.list.d/github-cli.list \
  && apt-get update && apt-get install -y --no-install-recommends gh \
  && rm -rf /var/lib/apt/lists/*

# Claude Code.
RUN npm install -g @anthropic-ai/claude-code

# Chromium and its system libraries for Playwright. Browsers live in a shared path so a project
# dependency on Playwright finds them. The repo's own Playwright (Storybook's story tests) may be
# another version: bootstrap.sh installs its Chromium into the same path, which the node user owns
# for that reason (the CDN is on the firewall allowlist).
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright@latest install --with-deps chromium \
  && chown -R node:node /ms-playwright \
  && rm -rf /var/lib/apt/lists/* /root/.npm

# The firewall script runs as root at start, and the node user may re-run it (it only re-applies
# the allowlist written at start; it takes no input from the caller).
COPY --chmod=755 init-firewall.sh entrypoint.sh bootstrap.sh /usr/local/bin/
RUN echo 'node ALL=(root) NOPASSWD: /usr/local/bin/init-firewall.sh' > /etc/sudoers.d/firewall \
  && chmod 0440 /etc/sudoers.d/firewall \
  && mkdir -p /workspace /home/node/.claude && chown node:node /workspace /home/node/.claude

ENV SANDBOX=1 \
    CLAUDE_CONFIG_DIR=/home/node/.claude \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /workspace
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
