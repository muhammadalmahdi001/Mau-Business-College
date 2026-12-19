// B4: route sweep. Lists every route of the B2/B3 routers from the live Express stack and calls it over HTTP
// (GET with dummy ids; POST with an empty body) as SUPER_ADMIN or APPLICANT. A 500 is a bug; 400/403/404 are fine here.
// Real data flows live in scripts/b4-flows.ts. Run with the API up: BASE=http://localhost:4040 npx tsx scripts/b4-smoke.ts
import { registryB3WorkflowRouter } from "../src/routes/registry-b3-workflow.js";
import { registryB3HrRouter } from "../src/routes/registry-b3-hr.js";
import { registryB3GovernanceRouter } from "../src/routes/registry-b3-governance.js";
import { registryB3ExecutiveRouter } from "../src/routes/registry-b3-executive.js";
import { registryB3ApplicantRouter } from "../src/routes/registry-b3-applicant.js";
import { registryB2GovernanceRouter } from "../src/routes/registry-b2-governance.js";
import { registryB2HrRouter } from "../src/routes/registry-b2-hr.js";
import { registryB2ApplicantRouter } from "../src/routes/registry-b2-applicant.js";
import { PASSWORD } from "./b4-seed.js";

const BASE = process.env.BASE ?? "http://localhost:4040";
const mounts: [string, any][] = [
  ["registry-b3-workflow", registryB3WorkflowRouter],
  ["registry-b3-hr", registryB3HrRouter],
  ["registry-b3-governance", registryB3GovernanceRouter],
  ["registry-b3-executive", registryB3ExecutiveRouter],
  ["registry-b3-applicant", registryB3ApplicantRouter],
  ["registry-b2-governance", registryB2GovernanceRouter],
  ["registry-b2-hr", registryB2HrRouter],
  ["registry-b2-applicant", registryB2ApplicantRouter],
];

async function login(email: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const j: any = await r.json();
  if (!j.token) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j.token;
}
async function main() {
  const staff = await login("super_admin@b4.test");
  const applicant = await login("applicant@b4.test");
  const tally: Record<string, number> = {};
  const bad: string[] = [];
  for (const [mount, router] of mounts) {
    for (const layer of router.stack) {
      if (!layer.route) continue;
      for (const method of Object.keys(layer.route.methods)) {
        const path: string = layer.route.path;
        const url = `${BASE}/api/${mount}${path.replace(/:[A-Za-z]+/g, "nope")}`;
        const token = /\/me\//.test(path) ? applicant : staff;
        const res = await fetch(url, {
          method: method.toUpperCase(),
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: method === "get" ? undefined : "{}",
        });
        const text = await res.text();
        const k = `${Math.floor(res.status / 100)}xx`;
        tally[k] = (tally[k] ?? 0) + 1;
        if (method === "get" && res.status >= 400 && res.status !== 404)
          bad.push(`GET-${res.status} /api/${mount}${path} :: ${text.slice(0, 100)}`);
        if (res.status >= 500)
          bad.push(
            `${res.status} ${method.toUpperCase()} /api/${mount}${path} :: ${text.slice(0, 160)}`,
          );
      }
    }
  }
  console.log(JSON.stringify(tally));
  console.log(bad.join("\n") || "no 5xx");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
