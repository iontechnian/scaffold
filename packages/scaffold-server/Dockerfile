# scaffold server: web UI + REST API + MCP over HTTP, in one image.
# Build from the repo root:  docker build -f packages/scaffold-server/Dockerfile -t scaffold-tasker .
ARG NODE_VERSION=24

# ---- build: compile all workspaces ------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS build
# Toolchain in case better-sqlite3 has no prebuilt binary for this Node/arch.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/tasker-core/package.json packages/tasker-core/
COPY packages/tasker-mcp/package.json packages/tasker-mcp/
COPY packages/scaffold-server/package.json packages/scaffold-server/
COPY packages/scaffold-web/package.json packages/scaffold-web/
RUN npm ci --no-audit --no-fund
COPY packages packages
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund

# ---- runtime -----------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim
# SCAFFOLD_HOST=0.0.0.0, SCAFFOLD_PORT=4317, SCAFFOLD_AUTH=token and SCAFFOLD_DATABASE_URL=sqlite:/data/tasker.db
# are filled in by docker-env.sh unless the old TASKER_ name is set (plain ENV would shadow it).
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/tasker-core/package.json packages/tasker-core/
COPY --from=build /app/packages/tasker-core/dist packages/tasker-core/dist
COPY --from=build /app/packages/tasker-mcp/package.json packages/tasker-mcp/
COPY --from=build /app/packages/tasker-mcp/dist packages/tasker-mcp/dist
COPY --from=build /app/packages/scaffold-server/package.json packages/scaffold-server/
COPY --from=build /app/packages/scaffold-server/dist packages/scaffold-server/dist
COPY --from=build /app/packages/scaffold-web/dist packages/scaffold-web/dist
COPY --from=build --chmod=755 /app/packages/scaffold-server/docker-env.sh /usr/local/bin/scaffold-env
# scaffold-admin, plus tasker-admin as the old name for it.
RUN printf '#!/bin/sh\nexec scaffold-env node /app/packages/scaffold-server/dist/admin.js "$@"\n' > /usr/local/bin/scaffold-admin \
 && chmod +x /usr/local/bin/scaffold-admin \
 && ln -s scaffold-admin /usr/local/bin/tasker-admin \
 && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.SCAFFOLD_PORT||process.env.TASKER_PORT||4317)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["scaffold-env"]
CMD ["node", "packages/scaffold-server/dist/index.js"]
