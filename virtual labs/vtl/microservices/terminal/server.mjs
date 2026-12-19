// Entry point: node microservices/terminal/server.mjs
import { createTerminalApp } from "./app.mjs";

if (
  process.env.NODE_ENV === "production" &&
  (!process.env.VTL_SECRET || process.env.VTL_SECRET === "dev-secret-change-me")
) {
  console.error("Refusing to start in production without a strong VTL_SECRET");
  process.exit(1);
}
const app = await createTerminalApp();
app.server.listen(app.cfg.port, app.cfg.host, () => {
  console.log(
    JSON.stringify({
      msg: "vtl-terminal listening",
      port: app.cfg.port,
      host: app.cfg.host,
      proxyPort: app.cfg.proxyPort,
      previewPort: app.cfg.previewPort,
      sandbox: app.manager.profile.profile,
      data: app.cfg.dataDir,
    }),
  );
});
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
