// Standalone gateway process: `node integration/gateway/main.mjs`
import { createGateway } from "./gateway.mjs";
const gw = createGateway();
try {
  await gw.start();
} catch (e) {
  console.error(
    JSON.stringify({
      level: "error",
      component: "gateway",
      msg: "startup failed",
      error: e.message,
    }),
  );
  process.exit(1);
}
let closing = false;
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    gw.log.info("shutting down", { signal: sig });
    await gw.stop();
    process.exit(0);
  });
// INT-167: SIGHUP re-reads the environment / MAU_ENV_FILE and applies every setting that can change without a restart (secrets included)
process.on("SIGHUP", () => {
  try {
    const r = gw.reload();
    gw.audit.record("gateway", "config.reloaded", null, {
      changed: r.changed,
      restart_required: r.restart_required,
      via: "SIGHUP",
    });
    gw.log.info("configuration reloaded", {
      changed: r.changed,
      restart_required: r.restart_required,
    });
  } catch (e) {
    gw.log.error("reload refused", { error: e.message });
  }
});
