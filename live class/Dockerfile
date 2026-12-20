FROM node:22-alpine
WORKDIR /app
COPY . .
RUN chmod +x deploy/docker-entrypoint.sh
ENV PORT=4300 LC_ENV=production
VOLUME /app/data
EXPOSE 4300
HEALTHCHECK CMD wget -qO- http://localhost:${PORT}/api/v1/ready || exit 1
CMD ["sh", "deploy/docker-entrypoint.sh"]
