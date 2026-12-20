# MAU Virtual Labs: BACKEND (VBL + VTL + integration gateway + the Technology Lab workbench: NETLAB, AILAB, Terminal).
# Build context: the "virtual labs" directory.
FROM python:3.12-slim

# Node 22 with npm (gateway, VTL and the workbench services use only the standard library; learners' terminals use npm).
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=node:22-bookworm-slim /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

# git, procps: learners' terminals (git projects, process tree). util-linux (unshare, prlimit, setpriv) is already in the base image.
RUN apt-get update && apt-get install -y --no-install-recommends git procps ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY vbl/backend/requirements-security.txt vbl/backend/requirements-pdf.txt /tmp/req/
RUN pip install --no-cache-dir -r /tmp/req/requirements-security.txt -r /tmp/req/requirements-pdf.txt \
 && useradd -r -u 10001 -m mau && useradd -r -u 10002 -m term && useradd -r -u 10003 -m lab \
 && mkdir -p /data && chmod 711 /data

COPY package.json ./
COPY integration ./integration
COPY shared ./shared
COPY launcher ./launcher
COPY vtl ./vtl
COPY vbl/backend ./vbl/backend
COPY deployment/render/backend ./deployment/render/backend
COPY deployment/render/patches ./deployment/render/patches
# Let the gateway reach the workbench (learner portal, Terminal, NETLAB, AILAB). Fails the build if an anchor changed upstream.
RUN node deployment/render/patches/workbench.mjs integration gateway \
 && chmod +x /app/deployment/render/backend/entrypoint.sh

ENV NODE_ENV=production MAU_ENV=production PYTHONDONTWRITEBYTECODE=1 MAU_DATA_DIR=/data
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||10000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/deployment/render/backend/entrypoint.sh"]
