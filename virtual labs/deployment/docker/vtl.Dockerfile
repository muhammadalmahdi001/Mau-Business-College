FROM node:22-alpine
WORKDIR /app
COPY vtl ./
USER node
ENV NODE_ENV=production VTL_BASE_PATH=/vtl PORT=4100
EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:4100/vtl/api/v1/health || exit 1
CMD ["node", "core/server.mjs"]
