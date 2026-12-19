FROM node:22-alpine
WORKDIR /app
COPY . .
ENV PORT=4300 LC_ENV=production
VOLUME /app/data
EXPOSE 4300
HEALTHCHECK CMD wget -qO- http://localhost:4300/api/v1/ready || exit 1
CMD ["node", "server.js"]
