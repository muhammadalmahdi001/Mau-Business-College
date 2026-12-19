# VTL terminal service. Build context: vtl/microservices   (docker build -f terminal/docker/Dockerfile -t vtl-terminal .)
FROM node:22-bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip util-linux procps git curl ca-certificates build-essential less nano vim-tiny tar gzip zip unzip \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /home/learner /srv/vtl-terminal /var/lib/vtl-terminal \
    && useradd --uid 10001 --create-home --shell /usr/sbin/nologin vtl \
    && chown -R vtl:vtl /srv/vtl-terminal /var/lib/vtl-terminal
WORKDIR /srv/vtl-terminal
COPY --chown=vtl:vtl _common ./_common
COPY --chown=vtl:vtl terminal ./terminal
# /home/learner must exist: each shell mounts the learner's workspace there inside its own namespace.
ENV TERM_DATA=/var/lib/vtl-terminal TERM_HOST=0.0.0.0 TERM_PORT=4200 TERM_PROXY_PORT=4201 TERM_SANDBOX=auto
USER vtl
EXPOSE 4200
VOLUME ["/var/lib/vtl-terminal"]
HEALTHCHECK --interval=20s --timeout=4s --retries=3 CMD node -e "fetch('http://127.0.0.1:4200/api/v1/terminal/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "terminal/server.mjs"]
