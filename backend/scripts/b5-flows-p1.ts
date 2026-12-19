// B5 live flows for STD-017, AUD-011, RIN-010/011, SCR-010 against a running server (BASE) and seeded database. Not idempotent.
import { call, check, report } from "./b4-lib.js";
const D = 86_400_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status >= 200 && r.status < 300 && f(r.body);

async function std() {
  const P = "/registry-b5-std/scholarships";
  const prog = (await call("PRINCIPAL", "GET", `${P}/options`)).body.programmes.find((p: any) =>
    /Diploma in Business/.test(p.name),
  ).id; // student 1 and 3 are on it, student 2 is not
  await check("STD options refused for trainer", "TRAINER", "GET", `${P}/options`, undefined, 403);
  await check("STD student cannot open a call", "STUDENT", "POST", `${P}/calls`, {}, 403);
  const bad = await check(
    "STD call: short criteria rejected",
    "FINANCE_OFFICER",
    "POST",
    `${P}/calls`,
    {
      title: "Bursary",
      sponsorName: "Equity",
      kind: "scholarship",
      amountKes: 50000,
      places: 1,
      semester: "2027-S1",
      criteria: "short",
      needBased: false,
      eligibleProgrammeIds: [],
      opensAt: iso(-D),
      closesAt: iso(10 * D),
    },
    400,
  );
  const mk = (extra: object) =>
    call("FINANCE_OFFICER", "POST", `${P}/calls`, {
      title: "Equity Bursary",
      sponsorName: "Equity Foundation",
      kind: "scholarship",
      amountKes: 150000,
      places: 1,
      semester: "2027 Semester 1",
      criteria: "Active students in good standing who show financial need.",
      needBased: true,
      eligibleProgrammeIds: [],
      opensAt: iso(-D),
      closesAt: iso(10 * D),
      ...extra,
    });
  const c1 = await mk({});
  await check(
    "STD open call (need based)",
    "FINANCE_OFFICER",
    "GET",
    `${P}/calls`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === c1.body.id)),
  );
  const c2 = await mk({
    title: "Programme-limited grant",
    needBased: false,
    amountKes: 20000,
    places: 2,
    eligibleProgrammeIds: [prog],
  });
  const sc = await check(
    "STD student sees eligibility",
    "STUDENT",
    "GET",
    `${P}/calls`,
    undefined,
    ok((b) => b.items.find((i: any) => i.id === c1.body.id)?.eligibility.ok === true),
  );
  await check(
    "STD student2 not eligible for programme-limited call",
    "STUDENT2",
    "GET",
    `${P}/calls`,
    undefined,
    ok((b) => b.items.find((i: any) => i.id === c2.body.id)?.eligibility.ok === false),
  );
  await check(
    "STD suspended student cannot apply",
    "STUDENT3",
    "POST",
    `${P}/calls/${c1.body.id}/apply`,
    { statement: "x".repeat(120), householdIncomeKes: 10000, dependants: 1, referee: null },
    409,
  );
  await check(
    "STD apply: statement too short",
    "STUDENT",
    "POST",
    `${P}/calls/${c1.body.id}/apply`,
    { statement: "short", householdIncomeKes: 10000, dependants: 1, referee: null },
    400,
  );
  await check(
    "STD apply: need-based call wants income",
    "STUDENT",
    "POST",
    `${P}/calls/${c1.body.id}/apply`,
    { statement: "x".repeat(120), householdIncomeKes: null, dependants: 1, referee: null },
    400,
  );
  const a1 = await check(
    "STD apply",
    "STUDENT",
    "POST",
    `${P}/calls/${c1.body.id}/apply`,
    {
      statement: "I need support to finish my diploma because my family income is low. ".repeat(2),
      householdIncomeKes: 12000,
      dependants: 3,
      referee: "Mr Otieno",
    },
    201,
  );
  await check(
    "STD cannot apply twice",
    "STUDENT",
    "POST",
    `${P}/calls/${c1.body.id}/apply`,
    { statement: "y".repeat(120), householdIncomeKes: 12000, dependants: 3, referee: null },
    409,
  );
  const a2 = await check(
    "STD second student applies",
    "STUDENT2",
    "POST",
    `${P}/calls/${c1.body.id}/apply`,
    {
      statement:
        "Please consider my application for this bursary, I am the first in my family. ".repeat(2),
      householdIncomeKes: 60000,
      dependants: 0,
      referee: null,
    },
    201,
  );
  await check(
    "STD staff ranks need first",
    "FINANCE_OFFICER",
    "GET",
    `${P}/calls/${c1.body.id}/applications`,
    undefined,
    ok(
      (b) =>
        b.items[0].id === a1.body.id &&
        b.items[0].rank === 1 &&
        b.items[0].householdIncomeKes === 12000,
    ),
  );
  await check(
    "STD auditor cannot see income",
    "AUDITOR",
    "GET",
    `${P}/calls/${c1.body.id}/applications`,
    undefined,
    ok((b) => b.items.every((i: any) => i.householdIncomeKes === null)),
  );
  await check(
    "STD student cannot read the committee list",
    "STUDENT",
    "GET",
    `${P}/calls/${c1.body.id}/applications`,
    undefined,
    403,
  );
  await check(
    "STD note required to decide",
    "FINANCE_OFFICER",
    "POST",
    `${P}/applications/${a1.body.id}/decide`,
    { outcome: "shortlisted", note: "ok" },
    400,
  );
  await check(
    "STD shortlist",
    "FINANCE_OFFICER",
    "POST",
    `${P}/applications/${a1.body.id}/decide`,
    { outcome: "shortlisted", note: "Strong case, shortlisted for award." },
    200,
  );
  await check(
    "STD finance cannot award above KES 100,000",
    "FINANCE_OFFICER",
    "POST",
    `${P}/applications/${a1.body.id}/decide`,
    { outcome: "awarded", awardedKes: 150000, note: "Awarding the full amount." },
    403,
  );
  await check(
    "STD award above call amount rejected",
    "PRINCIPAL",
    "POST",
    `${P}/applications/${a1.body.id}/decide`,
    { outcome: "awarded", awardedKes: 160000, note: "Awarding too much." },
    400,
  );
  await check(
    "STD principal awards",
    "PRINCIPAL",
    "POST",
    `${P}/applications/${a1.body.id}/decide`,
    { outcome: "awarded", awardedKes: 150000, note: "Awarded the full bursary." },
    200,
  );
  await check(
    "STD award wrote a Scholarship row",
    "STUDENT",
    "GET",
    `${P}/mine`,
    undefined,
    ok(
      (b) =>
        b.items.find((i: any) => i.id === a1.body.id)?.status === "awarded" &&
        b.items[0].awardedKes === 150000,
    ),
  );
  await check(
    "STD no places left",
    "PRINCIPAL",
    "POST",
    `${P}/applications/${a2.body.id}/decide`,
    { outcome: "awarded", awardedKes: 50000, note: "Trying to award a second." },
    400,
  );
  await check(
    "STD decided application cannot move again",
    "PRINCIPAL",
    "POST",
    `${P}/applications/${a1.body.id}/decide`,
    { outcome: "declined", note: "Changing my mind later." },
    409,
  );
  await check(
    "STD student withdraws own",
    "STUDENT2",
    "POST",
    `${P}/applications/${a2.body.id}/withdraw`,
    { note: "Found other funding" },
    200,
  );
  await check(
    "STD cannot withdraw someone else's",
    "STUDENT",
    "POST",
    `${P}/applications/${a2.body.id}/withdraw`,
    { note: "" },
    404,
  );
  await check(
    "STD close call",
    "REGISTRAR",
    "POST",
    `${P}/calls/${c2.body.id}/close`,
    { note: "Funds redirected" },
    200,
  );
  await check(
    "STD closed call refuses applications",
    "STUDENT",
    "POST",
    `${P}/calls/${c2.body.id}/apply`,
    { statement: "z".repeat(120), householdIncomeKes: null, dependants: 0, referee: null },
    409,
  );
  void bad;
  void sc;
}
async function aud() {
  const P = "/registry-b5-aud/control-tests";
  const from = iso(-30 * D),
    to = iso(D);
  await check("AUD refused for trainer", "TRAINER", "GET", P, undefined, 403);
  await check("AUD principal can read, not plan", "PRINCIPAL", "POST", P, {}, 403);
  const pop = await check(
    "AUD population for receipts",
    "AUDITOR",
    "GET",
    `${P}/population?area=receipts&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    undefined,
    ok((b) => b.known === true),
  );
  await check(
    "AUD sample below minimum rejected",
    "AUDITOR",
    "POST",
    P,
    {
      controlName: "Receipt issuing",
      area: "payroll",
      objective: "Every payroll payment is approved by HR and Finance.",
      procedure: "Match payslip to approval record for each sampled employee.",
      population: 200,
      sampleSize: 10,
      tolerableExceptions: 1,
      periodFrom: from,
      periodTo: to,
    },
    400,
  );
  await check(
    "AUD sample larger than population rejected",
    "AUDITOR",
    "POST",
    P,
    {
      controlName: "Receipt issuing",
      area: "payroll",
      objective: "Every payroll payment is approved by HR and Finance.",
      procedure: "Match payslip to approval record for each sampled employee.",
      population: 5,
      sampleSize: 9,
      tolerableExceptions: 1,
      periodFrom: from,
      periodTo: to,
    },
    400,
  );
  const audit = await call("AUDITOR", "GET", `${P}/options`);
  void pop;
  const t = await check(
    "AUD plan manual test",
    "AUDITOR",
    "POST",
    P,
    {
      controlName: "Payroll approval",
      area: "payroll",
      objective: "Every payroll payment is approved by HR and Finance.",
      procedure: "Match payslip to approval record for each sampled employee.",
      population: 4,
      sampleSize: 4,
      tolerableExceptions: 0,
      periodFrom: from,
      periodTo: to,
    },
    201,
  );
  const id = t.body.id;
  await check(
    "AUD cannot draw for payroll",
    "AUDITOR",
    "POST",
    `${P}/${id}/draw`,
    { seed: 7 },
    400,
  );
  await check(
    "AUD conclude too early",
    "AUDITOR",
    "POST",
    `${P}/${id}/conclude`,
    { conclusion: "effective", note: "Everything looked fine to me today." },
    409,
  );
  await check(
    "AUD duplicate reference rejected",
    "AUDITOR",
    "POST",
    `${P}/${id}/samples`,
    { items: [{ reference: "PAY-1" }, { reference: "pay-1" }] },
    400,
  );
  await check(
    "AUD more than sample size rejected",
    "AUDITOR",
    "POST",
    `${P}/${id}/samples`,
    { items: [1, 2, 3, 4, 5].map((n) => ({ reference: `PAY-${n}` })) },
    400,
  );
  await check(
    "AUD list sample",
    "AUDITOR",
    "POST",
    `${P}/${id}/samples`,
    { items: [1, 2, 3, 4].map((n) => ({ reference: `PAY-${n}`, amountKes: n * 1000 })) },
    201,
  );
  const d = (await call("AUDITOR", "GET", `${P}/${id}`)).body;
  for (const [i, s] of d.samples.entries())
    await check(
      `AUD test item ${i + 1}`,
      "AUDITOR",
      "POST",
      `${P}/${id}/samples/${s.id}/result`,
      i === 2
        ? { result: "exception", note: "No HR approval on file." }
        : { result: "pass", note: "" },
      200,
    );
  await check(
    "AUD exception needs a description",
    "AUDITOR",
    "POST",
    `${P}/${id}/samples/${d.samples[0].id}/result`,
    { result: "exception", note: "bad" },
    400,
  );
  await check(
    "AUD detail suggests deficient",
    "AUDITOR",
    "GET",
    `${P}/${id}`,
    undefined,
    ok((b) => b.suggested === "ineffective" || b.suggested === "deficient"),
  );
  await check(
    "AUD cannot conclude effective with exceptions over tolerance",
    "AUDITOR",
    "POST",
    `${P}/${id}/conclude`,
    { conclusion: "effective", note: "Everything looked fine to me today." },
    409,
  );
  await check(
    "AUD conclude ineffective",
    "AUDITOR",
    "POST",
    `${P}/${id}/conclude`,
    { conclusion: "ineffective", note: "One of four payroll payments had no HR approval on file." },
    200,
  );
  await check(
    "AUD concluded test is locked",
    "AUDITOR",
    "POST",
    `${P}/${id}/samples`,
    { items: [{ reference: "X" }] },
    409,
  );
  // linked audit raises a finding, drawn sample for payments
  const ia = await call("AUDITOR", "POST", "/internal-audits", {
    title: "B5 finance audit",
    scope: "Payments",
    scheduledAt: iso(D),
  });
  void audit;
  void ia;
}
async function rin() {
  const P = "/registry-b5-rin/inspection-findings";
  await check("RIN refused for student", "STUDENT", "GET", P, undefined, 403);
  await check("RIN college cannot issue", "QA_OFFICER", "POST", P, {}, 403);
  await check(
    "RIN short description rejected",
    "REGULATORY_INSPECTOR",
    "POST",
    P,
    {
      inspectionRef: "TVETA-2027-01",
      area: "training",
      title: "Missing records",
      description: "too short",
      severity: "major",
    },
    400,
  );
  const f = await check(
    "RIN inspector issues major finding",
    "REGULATORY_INSPECTOR",
    "POST",
    P,
    {
      inspectionRef: "TVETA-2027-01",
      area: "assessment",
      standardRef: "Std 4.2",
      title: "Assessment moderation not evidenced",
      description:
        "No moderation records were available for the Term 2 practical assessments in the Business department.",
      severity: "major",
    },
    201,
  );
  const id = f.body.id;
  await check(
    "RIN default due date is 30 days",
    "REGULATORY_INSPECTOR",
    "GET",
    `${P}/${id}`,
    undefined,
    ok((b) => Math.round((new Date(b.responseDue).getTime() - Date.now()) / D) === 30),
  );
  await check(
    "RIN trainer cannot draft",
    "TRAINER",
    "POST",
    `${P}/${id}/draft`,
    { body: "x".repeat(60), actions: [] },
    403,
  );
  await check(
    "RIN major finding needs an action plan",
    "QA_OFFICER",
    "POST",
    `${P}/${id}/draft`,
    {
      body: "The college accepts the finding and will introduce a moderation log for every practical assessment.",
      actions: [],
    },
    400,
  );
  await check(
    "RIN QA drafts",
    "QA_OFFICER",
    "POST",
    `${P}/${id}/draft`,
    {
      body: "The college accepts the finding and will introduce a moderation log for every practical assessment.",
      actions: [
        { action: "Introduce a moderation log template", owner: "QA Officer", due: iso(20 * D) },
      ],
    },
    200,
  );
  await check("RIN QA cannot submit", "QA_OFFICER", "POST", `${P}/${id}/submit`, {}, 403);
  await check(
    "RIN draft can be edited",
    "QA_OFFICER",
    "POST",
    `${P}/${id}/draft`,
    {
      body: "The college accepts the finding and will introduce a moderation log for every practical assessment, checked by heads of department.",
      actions: [
        { action: "Introduce a moderation log template", owner: "QA Officer", due: iso(20 * D) },
      ],
    },
    200,
  );
  await check(
    "RIN inspector cannot judge before submission",
    "REGULATORY_INSPECTOR",
    "POST",
    `${P}/${id}/judge`,
    { accept: true, note: "fine" },
    409,
  );
  await check("RIN principal submits", "PRINCIPAL", "POST", `${P}/${id}/submit`, {}, 200);
  await check(
    "RIN submitted response cannot be edited",
    "QA_OFFICER",
    "POST",
    `${P}/${id}/draft`,
    { body: "y".repeat(60), actions: [] },
    409,
  );
  await check(
    "RIN returning needs a reason",
    "REGULATORY_INSPECTOR",
    "POST",
    `${P}/${id}/judge`,
    { accept: false, note: "no" },
    400,
  );
  await check(
    "RIN inspector returns",
    "REGULATORY_INSPECTOR",
    "POST",
    `${P}/${id}/judge`,
    { accept: false, note: "The action plan has no date for the first moderation cycle." },
    200,
  );
  await check(
    "RIN second round drafted",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${P}/${id}/draft`,
    {
      body: "Revised: the first moderation cycle runs in week 6 and the log is reviewed monthly by the Deputy Principal.",
      actions: [
        { action: "Run the first moderation cycle", owner: "Head of Business", due: iso(15 * D) },
      ],
    },
    200,
  );
  await check("RIN deputy submits", "DEPUTY_PRINCIPAL", "POST", `${P}/${id}/submit`, {}, 200);
  await check(
    "RIN cannot close before acceptance",
    "REGULATORY_INSPECTOR",
    "POST",
    `${P}/${id}/close`,
    { note: "Verified on site" },
    409,
  );
  await check(
    "RIN accepted",
    "REGULATORY_INSPECTOR",
    "POST",
    `${P}/${id}/judge`,
    { accept: true, note: "Plan is adequate." },
    200,
  );
  await check(
    "RIN closed",
    "REGULATORY_INSPECTOR",
    "POST",
    `${P}/${id}/close`,
    { note: "Verified the moderation log on site." },
    200,
  );
  await check(
    "RIN detail keeps both rounds",
    "AUDITOR",
    "GET",
    `${P}/${id}`,
    undefined,
    ok((b) => b.responses.length === 2 && b.status === "closed"),
  );
  await check(
    "RIN list tally",
    "PRINCIPAL",
    "GET",
    `${P}?scope=college`,
    undefined,
    ok((b) => typeof b.tally.overdue === "number"),
  );
}
async function scr() {
  const P = "/registry-b5-scr/command-injection";
  await check("SCR refused for student", "STUDENT", "GET", `${P}/sinks`, undefined, 403);
  await check("SCR auditor cannot scan", "AUDITOR", "POST", `${P}/scan`, {}, 403);
  const s = await check(
    "SCR scan runs",
    "ICT_ADMIN",
    "POST",
    `${P}/scan`,
    {},
    ok((b) => b.filesScanned > 100),
  );
  const l = await check(
    "SCR sinks listed",
    "ICT_ADMIN",
    "GET",
    `${P}/sinks?status=all`,
    undefined,
    ok((b) => b.items.length > 0 && b.lastScan.sinksFound === s.body.sinksFound),
  );
  await check(
    "SCR rescan finds nothing new",
    "ICT_ADMIN",
    "POST",
    `${P}/scan`,
    {},
    ok((b) => b.newSinks === 0 && b.goneSinks === 0),
  );
  const items = l.body.items as any[];
  const low = items.find((i) => i.risk !== "high" && i.status === "open");
  const high = items.find((i) => i.risk === "high" && i.status === "open");
  if (low) {
    await check(
      "SCR reason too short",
      "ICT_ADMIN",
      "POST",
      `${P}/sinks/${low.id}/triage`,
      { to: "accepted_safe", rationale: "ok" },
      400,
    );
    await check(
      "SCR accept low/medium",
      "ICT_ADMIN",
      "POST",
      `${P}/sinks/${low.id}/triage`,
      { to: "accepted_safe", rationale: "Fixed command and arguments, no user input reaches it." },
      200,
    );
    await check(
      "SCR cannot jump to fixed",
      "ICT_ADMIN",
      "POST",
      `${P}/sinks/${items.find((i) => i.id !== low.id && i.status === "open")?.id ?? low.id}/triage`,
      { to: "fixed", rationale: "Changed the code to not use it anymore." },
      400,
    );
  }
  if (high) {
    await check(
      "SCR ICT cannot accept high risk",
      "ICT_ADMIN",
      "POST",
      `${P}/sinks/${high.id}/triage`,
      { to: "accepted_safe", rationale: "x".repeat(80) },
      400,
    );
    await check(
      "SCR Super Admin needs a long reason",
      "SUPER_ADMIN",
      "POST",
      `${P}/sinks/${high.id}/triage`,
      { to: "accepted_safe", rationale: "Looks fine.".repeat(2) },
      400,
    );
    await check(
      "SCR high risk can be marked fix required",
      "ICT_ADMIN",
      "POST",
      `${P}/sinks/${high.id}/triage`,
      { to: "fix_required", rationale: "Replace with an argument array and no shell." },
      200,
    );
  }
  console.log(`sinks: ${items.length}, high: ${items.filter((i) => i.risk === "high").length}`);
}
async function main() {
  for (const [n, f] of Object.entries({ std, aud, rin, scr })) {
    if (process.env.ONLY && !process.env.ONLY.split(",").includes(n)) continue;
    try {
      await f();
    } catch (e) {
      console.log(`FLOW ${n} crashed:`, e);
    }
  }
  report();
}
main();
