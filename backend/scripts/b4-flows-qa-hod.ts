// B4 flows: QMS-018 root-cause analysis and HOD-012 programme resource requests (needs b4ca1, b4prog1 and a DEPARTMENT_HEAD staff profile with department ICT).
import { check, report } from "./b4-lib.js";
const Q = "/registry-b4-qa",
  H = "/registry-b4-hod";
const iso = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
async function main() {
  await check(
    "rca actions",
    "QA_OFFICER",
    "GET",
    `${Q}/root-cause/actions`,
    undefined,
    (r) => r.status === 200 && r.body.items.some((i: any) => i.id === "b4ca1"),
  );
  await check(
    "finance refused",
    "FINANCE_OFFICER",
    "GET",
    `${Q}/root-cause/actions`,
    undefined,
    403,
  );
  const draft = {
    problem: "Results for the Level 5 unit were posted to the portal three weeks late.",
    method: "both",
    whys: [
      { question: "Why late?", answer: "Marks arrived after the deadline." },
      {
        question: "Why did marks arrive late?",
        answer: "Trainers had no reminder before moderation.",
      },
      { question: "Why no reminder?", answer: "Nobody owns the moderation calendar." },
    ],
    causes: [
      {
        category: "process",
        cause: "No moderation calendar",
        evidence: "Calendar absent in audit",
        isRoot: true,
      },
      { category: "people", cause: "Trainer workload", evidence: "", isRoot: false },
    ],
    rootCause: "",
    rootCategory: null,
    verification: "",
    recurrenceRisk: "medium",
  };
  await check(
    "bad category refused",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/action/b4ca1/save`,
    { ...draft, causes: [{ category: "weather", cause: "Rain", evidence: "", isRoot: false }] },
    400,
  );
  const s = await check(
    "save draft",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/action/b4ca1/save`,
    draft,
    200,
  );
  const id = s.body.id;
  await check(
    "submit incomplete refused",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/${id}/submit`,
    {},
    400,
  );
  const full = {
    ...draft,
    rootCause: "Nobody owns the moderation calendar, so deadlines are not tracked or reminded.",
    rootCategory: "process",
    verification: "No late results across the next two assessment cycles.",
    recurrenceRisk: "low",
  };
  const s2 = await check(
    "save complete (warns: low risk vs process ok)",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/action/b4ca1/save`,
    { ...full, rootCause: "Human error: the trainer was careless about the deadline." },
    (r) => r.status === 200 && r.body.warnings.length >= 1,
  );
  await check("save fixed", "QA_OFFICER", "POST", `${Q}/root-cause/action/b4ca1/save`, full, 200);
  await check("submit", "QA_OFFICER", "POST", `${Q}/root-cause/${id}/submit`, {}, 200);
  await check(
    "edit while submitted refused",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/action/b4ca1/save`,
    full,
    409,
  );
  await check(
    "analyst cannot review own",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/${id}/review`,
    { accept: true, note: "Looks right to me." },
    403,
  );
  await check(
    "trainer cannot review",
    "TRAINER",
    "POST",
    `${Q}/root-cause/${id}/review`,
    { accept: true, note: "Looks right to me." },
    403,
  );
  await check(
    "principal returns",
    "PRINCIPAL",
    "POST",
    `${Q}/root-cause/${id}/review`,
    { accept: false, note: "Add evidence for the calendar claim." },
    200,
  );
  await check(
    "returned can be re-saved",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/action/b4ca1/save`,
    full,
    200,
  );
  await check("resubmit", "QA_OFFICER", "POST", `${Q}/root-cause/${id}/submit`, {}, 200);
  await check(
    "principal accepts",
    "PRINCIPAL",
    "POST",
    `${Q}/root-cause/${id}/review`,
    { accept: true, note: "Evidence now sufficient." },
    200,
  );
  await check(
    "accepted is locked",
    "QA_OFFICER",
    "POST",
    `${Q}/root-cause/action/b4ca1/save`,
    full,
    409,
  );
  await check(
    "patterns",
    "AUDITOR",
    "GET",
    `${Q}/root-cause/patterns`,
    undefined,
    (r) => r.status === 200 && r.body.accepted >= 1,
  );
  await check(
    "detail",
    "QA_OFFICER",
    "GET",
    `${Q}/root-cause/action/b4ca1`,
    undefined,
    (r) =>
      r.status === 200 &&
      r.body.analysis.status === "accepted" &&
      r.body.analysis.events.length >= 6,
  );

  // HOD-012
  const o = await check(
    "options",
    "DEPARTMENT_HEAD",
    "GET",
    `${H}/resource-requests/options`,
    undefined,
    (r) => r.status === 200 && r.body.department === "ICT" && r.body.canRequest === true,
  );
  const req = {
    programmeId: "b4prog1",
    kind: "equipment",
    title: "Welding practice stations",
    justification:
      "The practical unit has 40 learners and only four working stations, so each learner gets under an hour a week.",
    items: [{ name: "Welding station", qty: 4, unitKes: 30000 }],
    priority: "high",
    studentsAffected: 40,
    neededBy: iso(40),
    submit: true,
  };
  await check(
    "finance cannot request",
    "FINANCE_OFFICER",
    "POST",
    `${H}/resource-requests`,
    req,
    403,
  );
  await check(
    "unknown programme refused",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests`,
    { ...req, programmeId: "nope" },
    400,
  );
  await check(
    "zero cost refused",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests`,
    { ...req, items: [{ name: "x item", qty: 1, unitKes: 0 }] },
    400,
  );
  await check(
    "short justification above 100k refused",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests`,
    {
      ...req,
      items: [{ name: "Welding station", qty: 4, unitKes: 60000 }],
      justification: "Needed for practicals, quite urgent.",
    },
    400,
  );
  const c = await check(
    "create",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests`,
    req,
    (r) => r.status === 201 && r.body.status === "submitted",
  );
  const hid = c.body.id;
  await check(
    "principal cannot endorse",
    "PRINCIPAL",
    "POST",
    `${H}/resource-requests/${hid}/endorse`,
    { endorse: true, note: "Fine by me." },
    403,
  );
  await check(
    "decide before endorse refused",
    "PRINCIPAL",
    "POST",
    `${H}/resource-requests/${hid}/decide`,
    { outcome: "approved", note: "Approve this one." },
    409,
  );
  await check(
    "detail shows headroom",
    "FINANCE_OFFICER",
    "GET",
    `${H}/resource-requests/${hid}`,
    undefined,
    (r) => r.status === 200 && r.body.headroom && r.body.totalKes === 120000,
  );
  await check(
    "finance endorses",
    "FINANCE_OFFICER",
    "POST",
    `${H}/resource-requests/${hid}/endorse`,
    { endorse: true, note: "Within the department budget lines." },
    200,
  );
  await check(
    "part approve needs smaller amount",
    "PRINCIPAL",
    "POST",
    `${H}/resource-requests/${hid}/decide`,
    { outcome: "partly_approved", approvedKes: 120000, note: "Approve part of it." },
    400,
  );
  await check(
    "queue for principal",
    "PRINCIPAL",
    "GET",
    `${H}/resource-requests?scope=queue`,
    undefined,
    (r) => r.status === 200 && r.body.items.some((x: any) => x.id === hid),
  );
  await check(
    "part approve",
    "PRINCIPAL",
    "POST",
    `${H}/resource-requests/${hid}/decide`,
    { outcome: "partly_approved", approvedKes: 90000, note: "Approve three stations for now." },
    (r) => r.status === 200 && r.body.approvedKes === 90000,
  );
  await check(
    "fulfil needs note",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests/${hid}/fulfil`,
    { note: "ok" },
    400,
  );
  await check(
    "fulfil",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests/${hid}/fulfil`,
    { note: "Three stations delivered." },
    200,
  );
  await check(
    "withdraw after fulfil refused",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests/${hid}/withdraw`,
    { note: "no longer needed" },
    409,
  );
  const big = await check(
    "big request",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/resource-requests`,
    {
      ...req,
      title: "Computer lab refresh",
      items: [{ name: "Desktop computer", qty: 10, unitKes: 60000 }],
      justification:
        req.justification +
        " The current machines cannot run the required design software and fail in every session.",
    },
    201,
  );
  await check(
    "finance endorses big",
    "FINANCE_OFFICER",
    "POST",
    `${H}/resource-requests/${big.body.id}/endorse`,
    { endorse: true, note: "Check against capital budget." },
    200,
  );
  await check(
    "deputy cannot decide above 200k",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${H}/resource-requests/${big.body.id}/decide`,
    { outcome: "approved", note: "Approving this big one." },
    403,
  );
  await check(
    "principal rejects",
    "PRINCIPAL",
    "POST",
    `${H}/resource-requests/${big.body.id}/decide`,
    { outcome: "rejected", note: "Phase it over two years." },
    200,
  );
  await check(
    "mine",
    "DEPARTMENT_HEAD",
    "GET",
    `${H}/resource-requests?scope=mine`,
    undefined,
    (r) => r.status === 200 && r.body.items.length >= 2,
  );
  await check("trainer refused", "TRAINER", "GET", `${H}/resource-requests`, undefined, 403);
  void o;
  void s2;
  process.exit(report() ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(2);
});
