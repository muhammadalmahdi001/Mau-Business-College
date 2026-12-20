# MAU Virtual Labs: BACKEND (VBL + VTL + integration gateway). Build context: the "virtual labs" directory.
FROM python:3.12-slim

# Node 22 (gateway, VTL and launcher use only the standard library: no npm install). The binary is copied from the official image.
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY vbl/backend/requirements-security.txt vbl/backend/requirements-pdf.txt /tmp/req/
RUN pip install --no-cache-dir -r /tmp/req/requirements-security.txt -r /tmp/req/requirements-pdf.txt \
 && useradd -r -u 10001 -m mau && mkdir -p /data && chown mau:mau /data

COPY package.json ./
COPY integration ./integration
COPY shared ./shared
COPY launcher ./launcher
COPY vtl ./vtl
COPY vbl/backend ./vbl/backend
COPY deployment/render/backend ./deployment/render/backend
RUN chmod +x /app/deployment/render/backend/entrypoint.sh

ENV NODE_ENV=production MAU_ENV=production PYTHONDONTWRITEBYTECODE=1 MAU_DATA_DIR=/data
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||10000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/deployment/render/backend/entrypoint.sh"]
