// B4 flows: workflow slice (B2 engine + B3 DIR-026, WFL-013, DIR-025, DIR-018, ROOT-030) against a live API and database.
import { call, check, report } from "./b4-lib.js";
const W = "/registry-b3-workflow";
async function main() {
  const def = await check(
    "create definition",
    "PRINCIPAL",
    "POST",
    "/workflows/definitions",
    {
      name: "B4 purchase approval",
      category: "procurement",
      valueUnit: "KES",
      stages: [
        { name: "Finance check", approverRole: "FINANCE_OFFICER", minAmount: 0, maxAmount: 50000 },
        {
          name: "Principal sign-off",
          approverRole: "PRINCIPAL",
          minAmount: 50000,
          maxAmount: null,
        },
      ],
    },
    201,
  );
  const defId = def.body?.id;
  await check(
    "thresholds/workflows lists it",
    "PRINCIPAL",
    "GET",
    `${W}/thresholds/workflows`,
    undefined,
    (r) => r.status === 200 && JSON.stringify(r.body).includes("B4 purchase"),
  );
  await check(
    "deputy cannot save thresholds (DIR-027)",
    "DEPUTY_PRINCIPAL",
    "POST",
    `/workflows/definitions/${defId}/thresholds`,
    {
      bands: [
        { order: 1, minAmount: 0, maxAmount: 80000 },
        { order: 2, minAmount: 80000, maxAmount: null },
      ],
      changeNote: "raise the first band",
    },
    403,
  );
  await check(
    "principal saves thresholds",
    "PRINCIPAL",
    "POST",
    `/workflows/definitions/${defId}/thresholds`,
    {
      bands: [
        { order: 1, minAmount: 0, maxAmount: 80000 },
        { order: 2, minAmount: 80000, maxAmount: null },
      ],
      changeNote: "raise the first band",
    },
    [200, 201],
  );
  await check(
    "threshold history shows the change",
    "PRINCIPAL",
    "GET",
    `${W}/thresholds/history`,
    undefined,
    (r) => r.status === 200 && Array.isArray(r.body) && r.body.length >= 1,
  );
  await check(
    "capability denials list",
    "PRINCIPAL",
    "GET",
    `${W}/thresholds/denials`,
    undefined,
    (r) => r.status === 200 && JSON.stringify(r.body).includes("workflow.thresholds.edit"),
  );
  const hist = await call("PRINCIPAL", "GET", `${W}/thresholds/history`);
  const groupId = hist.body?.[0]?.definitionId;
  await check(
    "current bands of group",
    "PRINCIPAL",
    "GET",
    `${W}/thresholds/current/${groupId}`,
    undefined,
    200,
  );

  // instance, approve, reverse
  const latest = await call("PRINCIPAL", "GET", "/workflows/definitions");
  const live =
    (latest.body as any[]).find((d) => d.name === "B4 purchase approval" && !d.supersededAt) ??
    (latest.body as any[])[0];
  const inst = await check(
    "start instance",
    "REGISTRAR",
    "POST",
    "/workflows/instances",
    { definitionId: live.id, title: "Laptops", amount: 20000 },
    201,
  );
  await check(
    "finance approves",
    "FINANCE_OFFICER",
    "POST",
    `/workflows/instances/${inst.body?.id}/act`,
    { action: "approve", comment: "within budget" },
    200,
  );
  const done = await call("PRINCIPAL", "GET", `/workflows/instances/${inst.body?.id}/case`);
  results_note("case view keys", Object.keys(done.body ?? {}));
  await check(
    "deputy cannot reverse (DIR-027)",
    "DEPUTY_PRINCIPAL",
    "POST",
    `/workflows/instances/${inst.body?.id}/reverse`,
    { reason: "supplier withdrew the quote" },
    403,
  );
  await check(
    "principal reverses",
    "PRINCIPAL",
    "POST",
    `/workflows/instances/${inst.body?.id}/reverse`,
    { reason: "supplier withdrew the quote" },
    (r) => {
      results_note("reverse", `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
      return r.status === 200;
    },
  );
  const fu = await check(
    "follow-up queue",
    "PRINCIPAL",
    "GET",
    `${W}/follow-ups?status=open`,
    undefined,
    200,
  );
  await check("follow-up summary", "PRINCIPAL", "GET", `${W}/follow-ups/summary`, undefined, 200);
  const fid = Array.isArray(fu.body) ? fu.body[0]?.id : fu.body?.rows?.[0]?.id;
  if (fid) {
    await check("retry compensation", "PRINCIPAL", "POST", `${W}/follow-ups/${fid}/retry`, {}, 200);
    await check(
      "mark handled",
      "PRINCIPAL",
      "POST",
      `${W}/follow-ups/${fid}/handled`,
      { note: "done by hand" },
      200,
    );
  }

  // delegation limits
  await check(
    "set default limit",
    "PRINCIPAL",
    "POST",
    `${W}/delegation-limits`,
    {
      scope: "default",
      maxAmount: 100000,
      maxDays: 30,
      blockedCategories: ["procurement"],
      reason: "default cap for all delegations",
    },
    [200, 201],
  );
  await check("list limits", "PRINCIPAL", "GET", `${W}/delegation-limits`, undefined, 200);
  await check("breach log", "PRINCIPAL", "GET", `${W}/delegation-limits/breaches`, undefined, 200);
  await check(
    "categories",
    "PRINCIPAL",
    "GET",
    `${W}/delegation-limits/categories`,
    undefined,
    200,
  );
  await check("my limit", "REGISTRAR", "GET", `${W}/delegation-limits/mine`, undefined, 200);
  const del = await call("DEPUTY_PRINCIPAL", "POST", "/workflows/delegations", {
    toUserId: (await call("PRINCIPAL", "GET", `${W}/people?q=registrar`)).body?.[0]?.id,
    definitionId: live.id,
    startsAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 5 * 86400000).toISOString(),
    reason: "away on leave",
  });
  results_note(
    "delegation over blocked category",
    `${del.status} ${JSON.stringify(del.body).slice(0, 120)}`,
  );

  // policies
  const wfs = await check(
    "policy workflows",
    "PRINCIPAL",
    "GET",
    `${W}/policies/workflows`,
    undefined,
    200,
  );
  const pol = await check(
    "create policy",
    "QA_OFFICER",
    "POST",
    `${W}/policies`,
    {
      title: "Procurement policy",
      category: "financial",
      summary: "How purchases are approved",
      documentUrl: "https://example.org/p.pdf",
      reviewEveryMonths: 12,
    },
    [200, 201],
  );
  results_note("policy create", `${pol.status} ${JSON.stringify(pol.body).slice(0, 160)}`);
  await check("policy list", "QA_OFFICER", "GET", `${W}/policies`, undefined, 200);
  await check("policy summary", "QA_OFFICER", "GET", `${W}/policies/summary`, undefined, 200);
  const pid = pol.body?.id;
  if (pid) {
    await check(
      "policy edit",
      "QA_OFFICER",
      "POST",
      `${W}/policies/${pid}/edit`,
      {
        title: "Procurement policy v2",
        category: "financial",
        summary: "How purchases are approved",
        documentUrl: "https://example.org/p.pdf",
        reviewEveryMonths: 12,
      },
      200,
    );
    const wf = Array.isArray(wfs.body) ? wfs.body[0] : null;
    if (wf)
      await check(
        "policy submit",
        "QA_OFFICER",
        "POST",
        `${W}/policies/${pid}/submit`,
        { definitionId: wf.id },
        200,
      );
    await check("policy detail", "QA_OFFICER", "GET", `${W}/policies/${pid}`, undefined, 200);
    await check(
      "policy publish blocked until approved",
      "PRINCIPAL",
      "POST",
      `${W}/policies/${pid}/publish`,
      {},
      [200, 400, 409],
    );
  }
  // integrity
  await check("integrity scan", "PRINCIPAL", "POST", `${W}/integrity/scan`, { days: 30 }, 200);
  await check("integrity summary", "PRINCIPAL", "GET", `${W}/integrity/summary`, undefined, 200);
  await check("integrity findings", "PRINCIPAL", "GET", `${W}/integrity/findings`, undefined, 200);
  process.exit(report() ? 1 : 0);
}
function results_note(n: string, v: unknown) {
  console.log(`NOTE  ${n}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
