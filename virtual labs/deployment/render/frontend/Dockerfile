# MAU Virtual Labs: FRONTEND (shell + reverse proxy to the labs backend). Build context: the "virtual labs" directory.
# Stage 1 adds the "Technology workbench" tile to the shell (build-time patch; the delivered files stay untouched in the repository).
FROM node:22-alpine AS shell
WORKDIR /w
COPY integration/gateway/public ./gateway/public
COPY deployment/render/patches/workbench.mjs /patches/workbench.mjs
RUN node /patches/workbench.mjs /w shell

FROM nginx:1.27-alpine
COPY --from=shell /w/gateway/public /usr/share/nginx/html/platform
COPY deployment/render/frontend/mau-shell-headers.conf deployment/render/frontend/mau-proxy.conf /etc/nginx/snippets/
COPY deployment/render/frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY deployment/render/frontend/30-mau-config.sh /docker-entrypoint.d/30-mau-config.sh
RUN chmod +x /docker-entrypoint.d/30-mau-config.sh
# Only these two variables are substituted into the template; nginx's own $variables are left alone.
ENV NGINX_ENVSUBST_FILTER=^LABS_API_(UPSTREAM|SCHEME)$
ENV LABS_API_UPSTREAM=127.0.0.1:10000
ENV LABS_API_SCHEME=http
ENV MAU_PORTAL_URL=/
EXPOSE 10000
