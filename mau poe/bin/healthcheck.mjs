#!/usr/bin/env node
// Container health check: exit 0 when the server answers /readyz with a success status, 1 otherwise. No dependencies.
import http from "node:http";
const port = Number(process.env.PORT ?? 8080);
const req = http.get({ host: "127.0.0.1", port, path: "/readyz", timeout: 4000 }, (res) => {
  res.resume();
  process.exit(res.statusCode && res.statusCode < 300 ? 0 : 1);
});
req.on("timeout", () => {
  req.destroy();
  process.exit(1);
});
req.on("error", () => process.exit(1));
