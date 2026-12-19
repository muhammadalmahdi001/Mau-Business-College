// B4 flows: executive slice (B3 DIR-002/003/004/007/015/017) against a live API and database.
import { call, check, report } from "./b4-lib.js";
const X = "/registry-b3-executive";
const TAG = Date.now().toString(36);
const iso = (d = 0) => new Date(Date.now() + d * 86400000).toISOString();
const rows = (b: any) => (Array.isArray(b) ? b : (b?.rows ?? b?.items ?? []));
async function main() {
  const reg = (await call("PRINCIPAL", "GET", `${X}/people?q=registrar`)).body?.[0]?.id;
  const trainer = (await call("PRINCIPAL", "GET", `${X}/people?q=trainer`)).body?.[0]?.id;
  await check("overview", "PRINCIPAL", "GET", `${X}/overview`, undefined, 200);
  await check("deputy overview", "DEPUTY_PRINCIPAL", "GET", `${X}/overview`, undefined, 200);
  await check("trainer blocked from overview", "TRAINER", "GET", `${X}/overview`, undefined, 403);
  await check("trends", "PRINCIPAL", "GET", `${X}/trends`, undefined, 200);
  await check("trend targets", "PRINCIPAL", "GET", `${X}/trends/targets`, undefined, 200);
  await check(
    "set trend target",
    "PRINCIPAL",
    "POST",
    `${X}/trends/targets`,
    {
      metric: "applications",
      year: new Date().getUTCFullYear(),
      target: 600,
      note: "Board target",
    },
    200,
  );
  await check("delivery", "PRINCIPAL", "GET", `${X}/delivery`, undefined, 200);
  await check("retention", "PRINCIPAL", "GET", `${X}/retention`, undefined, 200);
  const per = await check(
    "budget periods",
    "PRINCIPAL",
    "GET",
    `${X}/budget/periods`,
    undefined,
    200,
  );
  const p0 = rows(per.body)[0];
  console.log("NOTE  period sample:", JSON.stringify(p0)?.slice(0, 120));
  await check(
    "budget board",
    "PRINCIPAL",
    "GET",
    `${X}/budget?period=${p0?.key ?? p0?.id ?? p0 ?? "2026-S1"}`,
    undefined,
    200,
  );
  await check("thresholds", "PRINCIPAL", "GET", `${X}/budget/thresholds`, undefined, 200);
  await check(
    "set thresholds",
    "PRINCIPAL",
    "POST",
    `${X}/budget/thresholds`,
    { warnPercent: 80, criticalPercent: 100, underPercent: 50 },
    200,
  );
  await check(
    "bad thresholds refused",
    "PRINCIPAL",
    "POST",
    `${X}/budget/thresholds`,
    { warnPercent: 120, criticalPercent: 100, underPercent: 50 },
    400,
  );
  await check("risk options", "TRAINER", "GET", `${X}/risks/options`, undefined, 200);
  const rk = await check(
    "add risk",
    "PRINCIPAL",
    "POST",
    `${X}/risks`,
    {
      title: `Funding gap ${TAG}`,
      description: "Capitation grant may arrive late.",
      category: "financial",
      likelihood: 4,
      impact: 4,
      ownerId: reg,
      mitigation: "Hold a 2-month reserve",
      reviewDate: iso(60),
    },
    [200, 201],
  );
  await check("risk register", "PRINCIPAL", "GET", `${X}/risks`, undefined, 200);
  await check("legacy risks", "PRINCIPAL", "GET", `${X}/risks/legacy`, undefined, 200);
  await check("risk detail", "PRINCIPAL", "GET", `${X}/risks/${rk.body?.id}`, undefined, 200);
  await check(
    "rescore",
    "PRINCIPAL",
    "POST",
    `${X}/risks/${rk.body?.id}/rescore`,
    { likelihood: 3, impact: 4, reason: "Reserve built up", reviewDate: iso(90) },
    200,
  );
  const ac = await check(
    "add action",
    "PRINCIPAL",
    "POST",
    `${X}/risks/${rk.body?.id}/actions`,
    { title: "Open reserve account", ownerId: trainer, dueDate: iso(14) },
    [200, 201],
  );
  await check("my actions", "TRAINER", "GET", `${X}/risks/my-actions`, undefined, 200);
  await check(
    "finish action",
    "TRAINER",
    "POST",
    `${X}/risks/actions/${ac.body?.id}/finish`,
    { to: "done", outcome: "Account opened" },
    200,
  );
  await check(
    "status",
    "PRINCIPAL",
    "POST",
    `${X}/risks/${rk.body?.id}/status`,
    { to: "treating" },
    200,
  );
  const inc = await check(
    "report incident",
    "TRAINER",
    "POST",
    `${X}/incidents`,
    {
      title: `Lab flood ${TAG}`,
      description: "Water leak in lab 2.",
      category: "facilities",
      severity: "high",
      occurredAt: iso(-1),
      riskId: null,
    },
    [200, 201],
  );
  await check("incidents", "PRINCIPAL", "GET", `${X}/incidents`, undefined, 200);
  await check(
    "incident escalate",
    "PRINCIPAL",
    "POST",
    `${X}/incidents/${inc.body?.id}/step`,
    { action: "escalate", note: "Needs facilities budget", riskId: rk.body?.id },
    [200, 409],
  );
  await check(
    "incident resolve",
    "PRINCIPAL",
    "POST",
    `${X}/incidents/${inc.body?.id}/step`,
    { action: "resolve", note: "Pipe replaced" },
    200,
  );
  await check(
    "close risk",
    "PRINCIPAL",
    "POST",
    `${X}/risks/${rk.body?.id}/close`,
    { note: "Reserve in place" },
    200,
  );
  await check(
    "staff-performance options",
    "PRINCIPAL",
    "GET",
    `${X}/staff-performance/options`,
    undefined,
    200,
  );
  await check("staff-performance", "PRINCIPAL", "GET", `${X}/staff-performance`, undefined, 200);
  const tr = await check(
    "training item",
    "PRINCIPAL",
    "POST",
    `${X}/training`,
    {
      staffUserId: trainer,
      title: "Assessment design",
      theme: "pedagogy",
      source: "request",
      ownerId: reg,
      dueDate: iso(30),
    },
    [200, 201],
  );
  await check("training plan", "PRINCIPAL", "GET", `${X}/training`, undefined, 200);
  await check("my training", "TRAINER", "GET", `${X}/training/mine`, undefined, 200);
  await check(
    "move training",
    "TRAINER",
    "POST",
    `${X}/training/${tr.body?.id}/move`,
    { to: "in_progress" },
    [200, 400],
  );
  process.exit(report() ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
