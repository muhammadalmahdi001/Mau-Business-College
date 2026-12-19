#!/usr/bin/env node
// Portal simulator command line (PRD-PRT-01).
//   MAU_GATEWAY_URL=http://127.0.0.1:8080 MAU_EVENT_SECRET_PORTAL=... MAU_PORTAL_SSO_SECRET=... node tools/portal-simulator/cli.mjs <command>
//   assertion --student <portalStudentId> [--registration <no>]   print a signed sign-in assertion
//   signin    --student <portalStudentId>                          sign in through the gateway with a fresh assertion
//   publish   <event-type> '<json data>'                           send one signed event
//   scenario  [--unified-id <mp_...>]                              programme, cohort, unit, timetable and (with an id) an official grade
//   suspend|reactivate|close  <unified-id>                          account-lifecycle events
//   units     <file.json>                                          load an official unit list: [{"code","title","programme","labs":["vbl","vtl"]}]
import { readFileSync } from "node:fs";
import { PortalSim } from "./portal-sim.mjs";

const argv = process.argv.slice(2),
  cmd = argv[0],
  E = process.env;
const flag = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const sim = new PortalSim({
  gatewayUrl: E.MAU_GATEWAY_URL || "http://127.0.0.1:8080",
  eventSecret: E.MAU_EVENT_SECRET_PORTAL,
  ssoSecret: E.MAU_PORTAL_SSO_SECRET,
  institution: E.MAU_INSTITUTION || "DEMO",
});
const need = (...k) => {
  const m = k.filter((x) => !E[x]);
  if (m.length) {
    console.error(`set ${m.join(", ")}`);
    process.exit(2);
  }
};
const show = (r) => {
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok === false || (r.status && r.status >= 400) ? 1 : 0);
};
try {
  if (cmd === "assertion") {
    need("MAU_PORTAL_SSO_SECRET");
    console.log(
      sim.assertion({
        studentId: flag("student"),
        trainerId: flag("trainer"),
        registrationNumber: flag("registration"),
      }),
    );
  } else if (cmd === "signin") {
    need("MAU_PORTAL_SSO_SECRET");
    const r = await sim.signIn({ studentId: flag("student"), trainerId: flag("trainer") });
    if (r.body?.vbl)
      r.body = {
        ...r.body,
        vbl: { token: "[hidden]" },
        vtl: { ...r.body.vtl, token: r.body.vtl?.token ? "[hidden]" : undefined },
      };
    show(r);
  } else if (cmd === "publish") {
    need("MAU_EVENT_SECRET_PORTAL");
    show(await sim.publish(argv[1], JSON.parse(argv[2])));
  } else if (cmd === "scenario") {
    need("MAU_EVENT_SECRET_PORTAL");
    show(await sim.scenario({ unifiedId: flag("unified-id") }));
  } else if (["suspend", "reactivate", "close"].includes(cmd)) {
    need("MAU_EVENT_SECRET_PORTAL");
    show(await sim[cmd](argv[1]));
  } else if (cmd === "units") {
    need("MAU_EVENT_SECRET_PORTAL");
    const r = await sim.loadUnits(JSON.parse(readFileSync(argv[1], "utf8")));
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.every((x) => x.status < 300) ? 0 : 1);
  } else {
    console.error(
      "commands: assertion | signin | publish | scenario | suspend | reactivate | close | units  (see the header of this file)",
    );
    process.exit(2);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
