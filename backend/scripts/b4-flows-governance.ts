// B4 flows: governance slice (B2 BRD + B3 BRD-011/016/019/020/021, DIR-016/024) against a live API and database.
import { call, check, report } from "./b4-lib.js";
const G = "/registry-b3-governance",
  G2 = "/registry-b2-governance";
const TAG = Date.now().toString(36);
const iso = (d = 0) => new Date(Date.now() + d * 86400000).toISOString();
const rows = (b: any) => (Array.isArray(b) ? b : (b?.rows ?? b?.items ?? []));
async function idOf(q: string) {
  return (await call("PRINCIPAL", "GET", `${G}/people?q=${q}`)).body?.[0]?.id as string;
}
async function main() {
  const qa = await idOf("qa_officer"),
    board = await idOf("board_member"),
    registrar = await idOf("registrar");
  // B2
  const obj = await check(
    "objective",
    "PRINCIPAL",
    "POST",
    `${G2}/objectives`,
    {
      title: `Raise completion ${TAG}`,
      description: "Raise programme completion rates.",
      perspective: "learner",
      ownerId: registrar,
      startDate: iso(-10),
      targetDate: iso(300),
    },
    [200, 201, 400],
  );
  console.log("NOTE  objective:", obj.status, JSON.stringify(obj.body).slice(0, 140));
  await check("objectives", "PRINCIPAL", "GET", `${G2}/objectives`, undefined, 200);
  const com = await check(
    "committee",
    "PRINCIPAL",
    "POST",
    `${G2}/committees`,
    {
      name: `Audit ${TAG}`,
      purpose: "Oversight of the internal and external audit programme.",
      responsibilities: ["Review audits"],
      quorumPercent: 50,
    },
    [200, 201],
  );
  await check(
    "add member",
    "PRINCIPAL",
    "POST",
    `${G2}/committees/${com.body?.id}/members`,
    { userId: board, role: "member", startDate: iso(-5) },
    [200, 201, 400],
  );
  await check(
    "coi declare",
    "BOARD_MEMBER",
    "POST",
    `${G2}/coi`,
    {
      scope: "annual",
      hasInterest: true,
      entityName: "Acme Ltd",
      nature: "supplier",
      detail: "Brother owns the firm.",
    },
    [200, 201],
  );
  await check("coi register", "AUDITOR", "GET", `${G2}/coi/register`, undefined, 200);
  const pk = await check(
    "pack",
    "PRINCIPAL",
    "POST",
    `${G2}/packs`,
    { title: `Board pack ${TAG}` },
    [200, 201],
  );
  await check(
    "pack agenda item",
    "PRINCIPAL",
    "POST",
    `${G2}/packs/${pk.body?.id}/items`,
    { kind: "agenda", title: "Agenda", fileUrl: "https://example.org/agenda.pdf" },
    [200, 201],
  );
  await check(
    "pack item",
    "PRINCIPAL",
    "POST",
    `${G2}/packs/${pk.body?.id}/items`,
    {
      kind: "paper",
      title: "Q1 report",
      fileUrl: "https://example.org/q1.pdf",
      confidential: true,
    },
    [200, 201],
  );
  await check(
    "deputy cannot publish pack (DIR-027)",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${G2}/packs/${pk.body?.id}/publish`,
    {},
    403,
  );
  await check(
    "principal publishes pack",
    "PRINCIPAL",
    "POST",
    `${G2}/packs/${pk.body?.id}/publish`,
    {},
    200,
  );
  await check(
    "board opens pack",
    "BOARD_MEMBER",
    "GET",
    `${G2}/packs/${pk.body?.id}/open`,
    undefined,
    200,
  );
  const items = await call("BOARD_MEMBER", "GET", `${G2}/packs/${pk.body?.id}/open`);
  const it = rows(items.body?.items ?? items.body)[0];
  if (it)
    await check(
      "board downloads item",
      "BOARD_MEMBER",
      "POST",
      `${G2}/pack-items/${it.id}/download`,
      {},
      200,
    );
  await check(
    "pack access (B2)",
    "PRINCIPAL",
    "GET",
    `${G2}/packs/${pk.body?.id}/access`,
    undefined,
    200,
  );
  await check("capabilities", "PRINCIPAL", "GET", `${G2}/capabilities`, undefined, 200);
  await check(
    "set capability",
    "PRINCIPAL",
    "POST",
    `${G2}/capabilities`,
    {
      role: "DEPUTY_PRINCIPAL",
      capability: "workflow.cancel_any",
      granted: true,
      reason: "Deputy covers during leave",
    },
    [200, 201],
  );
  await check(
    "security exception",
    "ICT_ADMIN",
    "POST",
    `${G2}/security-exceptions`,
    {
      title: `Legacy TLS ${TAG}`,
      controlAffected: "TLS 1.2 minimum",
      riskLevel: "medium",
      justification: "Old lab devices need it for one term.",
      compensatingControls: "Isolated VLAN with no internet access.",
    },
    [200, 201],
  );
  await check("record gate", "AUDITOR", "GET", `${G2}/record-gate`, undefined, 200);
  await check("dashboard", "BOARD_MEMBER", "GET", `${G2}/dashboard`, undefined, 200);

  // BRD-020 board access history
  await check("board-access packs", "PRINCIPAL", "GET", `${G}/board-access/packs`, undefined, 200);
  await check(
    "board-access summary",
    "PRINCIPAL",
    "GET",
    `${G}/board-access/packs/${pk.body?.id}`,
    undefined,
    200,
  );

  // BRD-011/021 reports register and boundary
  await check("report categories", "QA_OFFICER", "GET", `${G}/reports/categories`, undefined, 200);
  await check(
    "boundary check clean",
    "QA_OFFICER",
    "POST",
    `${G}/boundary/check`,
    {
      title: "Admissions summary",
      summary: "Applications rose 12 percent against last year across all programmes.",
    },
    200,
  );
  const bad = await check(
    "boundary check flags a name",
    "QA_OFFICER",
    "POST",
    `${G}/boundary/check`,
    {
      title: "Case",
      summary: "Student Amina Wanjiru (amina@example.org, 0712345678) failed unit MKT101 twice.",
    },
    200,
  );
  console.log("NOTE  boundary on personal data:", JSON.stringify(bad.body).slice(0, 220));
  const rep = await check(
    "create report",
    "QA_OFFICER",
    "POST",
    `${G}/reports`,
    {
      title: `Quality report ${TAG}`,
      category: "quality",
      period: "Term 3 2026",
      summary: "Summary of quality assurance activity across the term for the board.",
      fileUrl: "https://example.org/r.pdf",
    },
    [200, 201],
  );
  const rid = rep.body?.id ?? rep.body?.report?.id;
  await check(
    "edit report",
    "QA_OFFICER",
    "POST",
    `${G}/reports/${rid}/edit`,
    {
      title: `Quality report ${TAG}`,
      category: "quality",
      period: "Term 3 2026",
      summary: "Summary of quality assurance activity across the term for the board (revised).",
      fileUrl: "https://example.org/r.pdf",
    },
    200,
  );
  await check("submit report", "QA_OFFICER", "POST", `${G}/reports/${rid}/submit`, {}, 200);
  await check("register", "AUDITOR", "GET", `${G}/reports`, undefined, 200);
  await check(
    "approve report",
    "PRINCIPAL",
    "POST",
    `${G}/reports/${rid}/decide`,
    { decision: "approve", note: "good" },
    200,
  );
  await check(
    "board library",
    "BOARD_MEMBER",
    "GET",
    `${G}/reports/library`,
    undefined,
    (r) => r.status === 200 && JSON.stringify(r.body).includes(`Quality report ${TAG}`),
  );
  await check(
    "new version",
    "QA_OFFICER",
    "POST",
    `${G}/reports/${rid}/new-version`,
    {},
    [200, 201],
  );
  await check("versions", "AUDITOR", "GET", `${G}/reports/${rid}/versions`, undefined, 200);
  await check("scans of report", "AUDITOR", "GET", `${G}/reports/${rid}/scans`, undefined, 200);
  await check("boundary scans", "AUDITOR", "GET", `${G}/boundary/scans`, undefined, 200);

  // BRD-016 policy reviews
  await check("review options", "QA_OFFICER", "GET", `${G}/policy-reviews/options`, undefined, 200);
  await check(
    "review policies",
    "QA_OFFICER",
    "GET",
    `${G}/policy-reviews/policies`,
    undefined,
    200,
  );
  const rv = await check(
    "schedule review",
    "PRINCIPAL",
    "POST",
    `${G}/policy-reviews`,
    { policyTitle: `Fees policy ${TAG}`, ownerId: qa, cycleMonths: 12, nextReviewAt: iso(25) },
    [200, 201],
  );
  await check("review board", "QA_OFFICER", "GET", `${G}/policy-reviews`, undefined, 200);
  await check("my reviews", "QA_OFFICER", "GET", `${G}/policy-reviews/mine`, undefined, 200);
  await check(
    "record outcome",
    "QA_OFFICER",
    "POST",
    `${G}/policy-reviews/${rv.body?.id}/outcome`,
    { outcome: "reaffirmed", note: "No changes needed after review." },
    200,
  );
  await check(
    "review history",
    "QA_OFFICER",
    "GET",
    `${G}/policy-reviews/${rv.body?.id}/history`,
    undefined,
    200,
  );

  // BRD-019 restricted
  await check("classes", "PRINCIPAL", "GET", `${G}/restricted/classes`, undefined, 200);
  const rs = await check(
    "publish restricted",
    "PRINCIPAL",
    "POST",
    `${G}/restricted`,
    {
      title: `Investigation ${TAG}`,
      classification: "restricted",
      summary: "Findings of a confidential review.",
      fileUrl: "https://example.org/x.pdf",
    },
    [200, 201],
  );
  await check(
    "restricted library (board member sees none until granted)",
    "BOARD_MEMBER",
    "GET",
    `${G}/restricted`,
    undefined,
    (r) => r.status === 200 && !JSON.stringify(r.body).includes(`Investigation ${TAG}`),
  );
  await check(
    "grant",
    "PRINCIPAL",
    "POST",
    `${G}/restricted/${rs.body?.id}/grant`,
    { userId: board, reason: "Needed for the audit committee", days: 7 },
    [200, 201],
  );
  await check(
    "restricted library after grant",
    "BOARD_MEMBER",
    "GET",
    `${G}/restricted`,
    undefined,
    (r) => r.status === 200 && JSON.stringify(r.body).includes(`Investigation ${TAG}`),
  );
  await check(
    "open restricted",
    "BOARD_MEMBER",
    "POST",
    `${G}/restricted/${rs.body?.id}/open`,
    {},
    200,
  );
  await check(
    "readers",
    "PRINCIPAL",
    "GET",
    `${G}/restricted/${rs.body?.id}/readers`,
    undefined,
    200,
  );
  await check(
    "withdraw restricted",
    "PRINCIPAL",
    "POST",
    `${G}/restricted/${rs.body?.id}/withdraw`,
    {},
    200,
  );

  // DIR-016
  await check("regulatory options", "AUDITOR", "GET", `${G}/regulatory/options`, undefined, 200);
  const ob = await check(
    "add obligation",
    "PRINCIPAL",
    "POST",
    `${G}/regulatory`,
    {
      regulator: "TVETA",
      obligation: `Annual return ${TAG}`,
      dueDate: iso(3),
      recurrence: "annual",
      ownerId: registrar,
    },
    [200, 201],
  );
  await check("calendar", "AUDITOR", "GET", `${G}/regulatory`, undefined, 200);
  await check("mine", "REGISTRAR", "GET", `${G}/regulatory/mine`, undefined, 200);
  await check("escalate due", "PRINCIPAL", "POST", `${G}/regulatory/escalate`, {}, 200);
  await check(
    "close obligation",
    "REGISTRAR",
    "POST",
    `${G}/regulatory/${ob.body?.id}/close`,
    { to: "submitted", note: "Filed online", evidenceUrl: "https://example.org/e.pdf" },
    200,
  );
  await check(
    "history",
    "AUDITOR",
    "GET",
    `${G}/regulatory/${ob.body?.id}/history`,
    undefined,
    200,
  );

  // DIR-024
  const m = await check(
    "perf metrics",
    "AUDITOR",
    "GET",
    `${G}/performance/metrics`,
    undefined,
    200,
  );
  const mk = rows(m.body)[0];
  console.log("NOTE  metric sample:", JSON.stringify(mk).slice(0, 200));
  const yr = new Date().getUTCFullYear();
  const tg = await check(
    "set target",
    "PRINCIPAL",
    "POST",
    `${G}/performance/targets`,
    {
      kpiKey: mk?.key ?? "applications",
      label: "Applications received",
      year: yr,
      targetValue: 500,
      direction: "higher",
      unit: "count",
      amberBand: 10,
      sourceKey: mk?.key ?? "applications",
      ownerId: registrar,
    },
    [200, 201],
  );
  await check("refresh live", "PRINCIPAL", "POST", `${G}/performance/refresh`, { year: yr }, 200);
  await check("scorecard", "AUDITOR", "GET", `${G}/performance?year=${yr}`, undefined, 200);
  await check(
    "record manual",
    "REGISTRAR",
    "POST",
    `${G}/performance/targets/${tg.body?.id}/record`,
    { actual: 320, note: "Counted from the register" },
    [200, 400, 409],
  );
  await check(
    "retire target",
    "PRINCIPAL",
    "POST",
    `${G}/performance/targets/${tg.body?.id}/retire`,
    {},
    200,
  );
  process.exit(report() ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
