FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY integration ./integration
COPY shared ./shared
COPY launcher ./launcher
USER node
ENV NODE_ENV=production MAU_GATEWAY_HOST=0.0.0.0
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/health/live || exit 1
CMD ["node", "integration/gateway/main.mjs"]
