import { createApp } from "./app.mjs";
const port = +process.env.PORT || 4100;
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.VTL_SECRET || process.env.VTL_SECRET === "dev-secret-change-me")
) {
  console.error("Refusing to start in production without a strong VTL_SECRET");
  process.exit(1);
}
const { server, registry, pilot } = await createApp({
  autopilot: process.env.VTL_AUTOPILOT !== "off",
});
server.listen(port, () =>
  console.log(
    `VTL batch 5 running: http://localhost:${port}  (${registry.size} services, ${pilot.jobs().length} autopilot jobs${pilot.timer ? " ACTIVE" : " off"})  dev logins: student1 / trainer1 / admin1, password "vtl-dev"`,
  ),
);
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    pilot.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
