# MAU Virtual Labs: FRONTEND (shell + reverse proxy to the labs backend). Build context: the "virtual labs" directory.
FROM nginx:1.27-alpine
COPY integration/gateway/public /usr/share/nginx/html/platform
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
