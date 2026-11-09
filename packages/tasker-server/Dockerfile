# scaffold-tasker server: web UI + REST API + MCP over HTTP, in one image.
# Build from the repo root:  docker build -f packages/tasker-server/Dockerfile -t scaffold-tasker .
ARG NODE_VERSION=24

# ---- build: compile all workspaces ------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS build
# Toolchain in case better-sqlite3 has no prebuilt binary for this Node/arch.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/tasker-core/package.json packages/tasker-core/
COPY packages/tasker-mcp/package.json packages/tasker-mcp/
COPY packages/tasker-server/package.json packages/tasker-server/
COPY packages/tasker-web/package.json packages/tasker-web/
RUN npm ci --no-audit --no-fund
COPY packages packages
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund

# ---- runtime -----------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production \
    TASKER_HOST=0.0.0.0 \
    TASKER_PORT=4317 \
    TASKER_AUTH=token \
    TASKER_DATABASE_URL=sqlite:/data/tasker.db
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/tasker-core/package.json packages/tasker-core/
COPY --from=build /app/packages/tasker-core/dist packages/tasker-core/dist
COPY --from=build /app/packages/tasker-mcp/package.json packages/tasker-mcp/
COPY --from=build /app/packages/tasker-mcp/dist packages/tasker-mcp/dist
COPY --from=build /app/packages/tasker-server/package.json packages/tasker-server/
COPY --from=build /app/packages/tasker-server/dist packages/tasker-server/dist
COPY --from=build /app/packages/tasker-web/dist packages/tasker-web/dist
RUN printf '#!/bin/sh\nexec node /app/packages/tasker-server/dist/admin.js "$@"\n' > /usr/local/bin/tasker-admin \
 && chmod +x /usr/local/bin/tasker-admin \
 && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.TASKER_PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "packages/tasker-server/dist/index.js"]
