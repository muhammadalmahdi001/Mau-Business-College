# syntax=docker/dockerfile:1
# Two stages: build the app and the server with the full toolchain, then ship only the built files on a small image that runs as a
# non-root user. The server is one bundled file, so the runtime image needs no node_modules at all.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# `npm install` (not `npm ci`): the lockfile predates the `pg` dependency; regenerate it with `npm install` and switch back to `npm ci`.
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run typecheck && npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=8080 POE_DATA_DIR=/data POE_STATIC_DIR=/app/dist-app
WORKDIR /app
RUN addgroup -S poe && adduser -S poe -G poe && mkdir -p /data && chown poe:poe /data
COPY --from=build --chown=poe:poe /app/dist-server ./dist-server
COPY --from=build --chown=poe:poe /app/dist-app ./dist-app
COPY --chown=poe:poe bin ./bin
USER poe
VOLUME ["/data"]
EXPOSE 8080
# One writer owns /data (the journal is locked), so run exactly one replica of this container per data volume.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "bin/healthcheck.mjs"]
STOPSIGNAL SIGTERM
CMD ["node", "dist-server/main.mjs", "serve"]
