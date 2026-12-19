// Run ONE feature as its own service:  node core/standalone.mjs IPL-003 4101
import { createApp } from "./app.mjs";
const [id, port = 4101] = process.argv.slice(2);
if (!id) {
  console.error("usage: node core/standalone.mjs <FEATURE-ID> [port]");
  process.exit(1);
}
const { server, registry } = await createApp({ only: [id], dataDir: `./data-${id}` });
if (!registry.size) {
  console.error(`No such feature: ${id}`);
  process.exit(1);
}
server.listen(+port, () =>
  console.log(`${id} standalone service on :${port}  POST /api/v1/services/${id}/run`),
);
