#!/usr/bin/env node
// Standalone entry point: `node server.mjs`. Configuration comes from NET_* environment variables (see config.mjs).
import { createNetlabApp } from './app.mjs';

const app = await createNetlabApp();
const { cfg, server } = app;
server.listen(cfg.port, cfg.host, () => {
  const a = server.address();
  console.log(`[netlab] listening on http://${cfg.host}:${a.port}  data=${cfg.dataDir}`);
});

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    console.log(`[netlab] ${sig} received, stopping`);
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    await app.close();
    process.exit(0);
  });
}
