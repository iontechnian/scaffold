# scaffold server: web UI + REST API + MCP over HTTP, in one image.
# Build from the repo root:  docker build -f packages/scaffold-server/Dockerfile -t scaffold .
ARG NODE_VERSION=24

# ---- build: compile all workspaces ------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/platform-core/package.json packages/platform-core/
COPY packages/platform-mcp/package.json packages/platform-mcp/
COPY packages/tasker-core/package.json packages/tasker-core/
COPY packages/tasker-mcp/package.json packages/tasker-mcp/
COPY packages/docs-core/package.json packages/docs-core/
COPY packages/docs-mcp/package.json packages/docs-mcp/
COPY packages/diagram-core/package.json packages/diagram-core/
COPY packages/diagram-mcp/package.json packages/diagram-mcp/
COPY packages/diagram-web/package.json packages/diagram-web/
COPY packages/github-core/package.json packages/github-core/
COPY packages/github-mcp/package.json packages/github-mcp/
COPY packages/runner-core/package.json packages/runner-core/
COPY packages/runner-mcp/package.json packages/runner-mcp/
COPY packages/scaffold-server/package.json packages/scaffold-server/
COPY packages/scaffold-web/package.json packages/scaffold-web/
# The runner (RUN-5) runs in sandboxes, not in this image: listed so `npm ci` matches the lockfile.
COPY packages/scaffold-runner/package.json packages/scaffold-runner/
COPY packages/scaffold-cli/package.json packages/scaffold-cli/
# Storybook (dev only, nothing of it ships): listed so `npm ci` matches the lockfile.
COPY packages/storybook/package.json packages/storybook/
RUN npm ci --no-audit --no-fund
COPY packages packages
# The runner's Agent SDK (with its bundled Claude Code binary) is a production dependency of a package
# the server never loads, so it is dropped after the prune rather than shipped.
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund \
 && rm -rf node_modules/@anthropic-ai node_modules/@scaffold/scaffold-runner

# ---- runtime -----------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim
# Image defaults go under SCAFFOLD_DEFAULT_<NAME>, which readEnv() reads after SCAFFOLD_<NAME> and the old
# TASKER_<NAME>: a value the user sets under either name wins, in the server and in `docker exec` commands.
# The database is Postgres only (decisions.md D86): set SCAFFOLD_DATABASE_URL=postgres://... at run time
# (compose.yaml points it at its postgres service); without it the server stops and says so.
# Docs' files (the data dir) default to /data, the image's volume.
# SCAFFOLD_SECRET_KEY (the key the GitHub token is encrypted with, `openssl rand -base64 32`) deliberately has
# no default here: set it at run time (compose.yaml passes it from .env) only when connecting GitHub.
ENV NODE_ENV=production \
    SCAFFOLD_DEFAULT_HOST=0.0.0.0 \
    SCAFFOLD_DEFAULT_PORT=4317 \
    SCAFFOLD_DEFAULT_DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/platform-core/package.json packages/platform-core/
COPY --from=build /app/packages/platform-core/dist packages/platform-core/dist
COPY --from=build /app/packages/platform-mcp/package.json packages/platform-mcp/
COPY --from=build /app/packages/platform-mcp/dist packages/platform-mcp/dist
COPY --from=build /app/packages/tasker-core/package.json packages/tasker-core/
COPY --from=build /app/packages/tasker-core/dist packages/tasker-core/dist
COPY --from=build /app/packages/tasker-mcp/package.json packages/tasker-mcp/
COPY --from=build /app/packages/tasker-mcp/dist packages/tasker-mcp/dist
COPY --from=build /app/packages/docs-core/package.json packages/docs-core/
COPY --from=build /app/packages/docs-core/dist packages/docs-core/dist
COPY --from=build /app/packages/docs-mcp/package.json packages/docs-mcp/
COPY --from=build /app/packages/docs-mcp/dist packages/docs-mcp/dist
COPY --from=build /app/packages/diagram-core/package.json packages/diagram-core/
COPY --from=build /app/packages/diagram-core/dist packages/diagram-core/dist
COPY --from=build /app/packages/diagram-mcp/package.json packages/diagram-mcp/
COPY --from=build /app/packages/diagram-mcp/dist packages/diagram-mcp/dist
COPY --from=build /app/packages/github-core/package.json packages/github-core/
COPY --from=build /app/packages/github-core/dist packages/github-core/dist
COPY --from=build /app/packages/github-mcp/package.json packages/github-mcp/
COPY --from=build /app/packages/github-mcp/dist packages/github-mcp/dist
COPY --from=build /app/packages/runner-core/package.json packages/runner-core/
COPY --from=build /app/packages/runner-core/dist packages/runner-core/dist
COPY --from=build /app/packages/runner-mcp/package.json packages/runner-mcp/
COPY --from=build /app/packages/runner-mcp/dist packages/runner-mcp/dist
COPY --from=build /app/packages/scaffold-server/package.json packages/scaffold-server/
COPY --from=build /app/packages/scaffold-server/dist packages/scaffold-server/dist
# diagram-web needs no runtime COPY: Vite bundles it into scaffold-web's dist.
COPY --from=build /app/packages/scaffold-web/dist packages/scaffold-web/dist
# The scaffold CLI (D89), so `docker compose exec tasker scaffold server init --admin <you>` sets up an instance.
COPY --from=build /app/packages/scaffold-cli/package.json packages/scaffold-cli/
COPY --from=build /app/packages/scaffold-cli/dist packages/scaffold-cli/dist
# scaffold, scaffold-server (its host commands), and scaffold-admin and tasker-admin, the old names, which
# print a notice and run scaffold (decisions.md D89 (1)).
RUN printf '#!/bin/sh\nexec node /app/packages/scaffold-cli/dist/main.js "$@"\n' > /usr/local/bin/scaffold \
 && printf '#!/bin/sh\nexec node /app/packages/scaffold-server/dist/index.js "$@"\n' > /usr/local/bin/scaffold-server \
 && printf '#!/bin/sh\nexec node /app/packages/scaffold-server/dist/admin.js "$@"\n' > /usr/local/bin/scaffold-admin \
 && chmod +x /usr/local/bin/scaffold /usr/local/bin/scaffold-server /usr/local/bin/scaffold-admin \
 && ln -s scaffold-admin /usr/local/bin/tasker-admin \
 && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4317
# The one place outside readEnv() that reads these names: it runs as a shell command without platform-core,
# so it repeats readEnv's order (SCAFFOLD_, TASKER_, SCAFFOLD_DEFAULT_).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.SCAFFOLD_PORT??process.env.TASKER_PORT??process.env.SCAFFOLD_DEFAULT_PORT??4317)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "packages/scaffold-server/dist/index.js"]
