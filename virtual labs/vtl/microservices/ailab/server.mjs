#!/usr/bin/env node
// Standalone entry point: `node server.mjs`. Configuration comes from AIL_* environment variables (see config.mjs).
import { createAilabApp } from "./app.mjs";

if (
  process.env.NODE_ENV === "production" &&
  (!process.env.VTL_SECRET || process.env.VTL_SECRET === "dev-secret-change-me")
) {
  console.error("Refusing to start in production without a strong VTL_SECRET");
  process.exit(1);
}
const app = await createAilabApp();
const { cfg, server } = app;
server.listen(cfg.port, cfg.host, () => {
  const a = server.address();
  console.log(
    `[ailab] listening on http://${cfg.host}:${a.port}  workers=${cfg.workers}  data=${cfg.dataDir}  notebook=${cfg.notebook ? "on" : "off"}`,
  );
});

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    console.log(`[ailab] ${sig} received, stopping`);
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    await app.close();
    process.exit(0);
  });
}
