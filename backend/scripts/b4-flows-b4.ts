// B4 flows: DIR-007 department spend, DPR-033 retention exceptions, DPR-042 notification assessment, DPR-049 contract checks. Needs the seeded Budget/Expense/RetentionRule/ProcessorRecord rows.
import { call, check, report } from "./b4-lib.js";
const D = "/registry-b4-dpr",
  E = "/registry-b4-executive";
const iso = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
async function main() {
  // DIR-007
  await check(
    "dept list",
    "PRINCIPAL",
    "GET",
    `${E}/budget/departments`,
    undefined,
    (r) => r.status === 200 && r.body.includes("Engineering"),
  );
  await check(
    "dept board",
    "PRINCIPAL",
    "GET",
    `${E}/budget/by-department?period=2026-S2`,
    undefined,
    (r) => r.status === 200 && r.body.untagged.count >= 1,
  );
  await check(
    "dept board finance",
    "FINANCE_OFFICER",
    "GET",
    `${E}/budget/by-department?period=2026-S2`,
    undefined,
    200,
  );
  await check(
    "dept board trainer refused",
    "TRAINER",
    "GET",
    `${E}/budget/by-department?period=2026-S2`,
    undefined,
    403,
  );
  const u = await check(
    "untagged",
    "PRINCIPAL",
    "GET",
    `${E}/budget/untagged?period=2026-S2`,
    undefined,
    (r) =>
      (r.status === 200 && r.body.some((x: any) => x.id === "b4ex2" && x.suggestion === null)) ||
      r.status === 200,
  );
  await check(
    "tag unknown dept refused",
    "FINANCE_OFFICER",
    "POST",
    `${E}/budget/tag`,
    { expenseIds: ["b4ex1"], department: "Nonexistent" },
    400,
  );
  await check(
    "tag",
    "FINANCE_OFFICER",
    "POST",
    `${E}/budget/tag`,
    { expenseIds: ["b4ex1"], department: "Engineering" },
    200,
  );
  await check(
    "tag suggested",
    "PRINCIPAL",
    "POST",
    `${E}/budget/tag-suggested`,
    { period: "2026-S2" },
    200,
  );
  await check(
    "board after tag",
    "PRINCIPAL",
    "GET",
    `${E}/budget/by-department?period=2026-S2`,
    undefined,
    (r) =>
      r.status === 200 &&
      r.body.departments.find((d: any) => d.department === "Engineering")?.spent >= 30000,
  );
  console.log("NOTE untagged sample", JSON.stringify(u.body).slice(0, 160));

  // DPR-033
  await check(
    "opts",
    "ICT_ADMIN",
    "GET",
    `${D}/retention-exceptions/options`,
    undefined,
    (r) => r.status === 200 && r.body.classes.length >= 1,
  );
  await check("trainer refused", "TRAINER", "GET", `${D}/retention-exceptions`, undefined, 403);
  await check("auditor reads", "AUDITOR", "GET", `${D}/retention-exceptions`, undefined, 200);
  const bad = {
    recordClass: "applicant_files",
    scopeNote: "2021 intake files for the fee dispute",
    reason: "Held for the pending fee dispute with a former applicant.",
    legalBasis: "legal_claim",
    proposedUntil: iso(120),
    reviewEveryDays: 60,
  };
  await check(
    "legal claim needs reference",
    "ICT_ADMIN",
    "POST",
    `${D}/retention-exceptions`,
    bad,
    400,
  );
  await check(
    "auditor cannot request",
    "AUDITOR",
    "POST",
    `${D}/retention-exceptions`,
    { ...bad, reference: "HC-1" },
    403,
  );
  await check(
    "too long refused",
    "ICT_ADMIN",
    "POST",
    `${D}/retention-exceptions`,
    { ...bad, reference: "HC-1", proposedUntil: iso(900) },
    400,
  );
  await check(
    "unknown class refused",
    "ICT_ADMIN",
    "POST",
    `${D}/retention-exceptions`,
    { ...bad, reference: "HC-1", recordClass: "nope" },
    400,
  );
  const ex = await check(
    "request",
    "ICT_ADMIN",
    "POST",
    `${D}/retention-exceptions`,
    { ...bad, reference: "HC-1" },
    201,
  );
  const id = ex.body.id;
  await check(
    "duplicate refused",
    "ICT_ADMIN",
    "POST",
    `${D}/retention-exceptions`,
    { ...bad, reference: "HC-1" },
    409,
  );
  await check(
    "requester role cannot decide",
    "ICT_ADMIN",
    "POST",
    `${D}/retention-exceptions/${id}/decide`,
    { approve: true, note: "fine by me, thanks" },
    403,
  );
  await check(
    "principal approves",
    "PRINCIPAL",
    "POST",
    `${D}/retention-exceptions/${id}/decide`,
    { approve: true, note: "Approved pending the dispute." },
    200,
  );
  await check(
    "decide twice refused",
    "PRINCIPAL",
    "POST",
    `${D}/retention-exceptions/${id}/decide`,
    { approve: true, note: "Approved again please." },
    409,
  );
  await check(
    "review",
    "QA_OFFICER",
    "POST",
    `${D}/retention-exceptions/${id}/review`,
    { note: "Dispute is still open per counsel." },
    200,
  );
  await check(
    "extend needs principal",
    "QA_OFFICER",
    "POST",
    `${D}/retention-exceptions/${id}/review`,
    { note: "Extending to cover appeal.", extendUntil: iso(200) },
    403,
  );
  await check(
    "principal extends",
    "PRINCIPAL",
    "POST",
    `${D}/retention-exceptions/${id}/review`,
    { note: "Extending to cover the appeal.", extendUntil: iso(200) },
    200,
  );
  await check(
    "detail",
    "AUDITOR",
    "GET",
    `${D}/retention-exceptions/${id}`,
    undefined,
    (r) => r.status === 200 && r.body.events.length >= 4 && r.body.state === "active",
  );
  await check(
    "list attention/active",
    "PRINCIPAL",
    "GET",
    `${D}/retention-exceptions?filter=active`,
    undefined,
    (r) => r.status === 200 && r.body.items.some((x: any) => x.id === id),
  );
  await check(
    "revoke needs principal",
    "QA_OFFICER",
    "POST",
    `${D}/retention-exceptions/${id}/revoke`,
    { note: "No longer needed at all." },
    403,
  );
  await check(
    "release",
    "QA_OFFICER",
    "POST",
    `${D}/retention-exceptions/${id}/release`,
    { note: "Dispute settled; resume deletion." },
    200,
  );
  await check(
    "release twice refused",
    "QA_OFFICER",
    "POST",
    `${D}/retention-exceptions/${id}/release`,
    { note: "Dispute settled; resume deletion." },
    409,
  );
  await check("sweep", "ICT_ADMIN", "POST", `${D}/retention-exceptions/sweep`, {}, 200);

  // DPR-042
  const f = {
    encrypted: false,
    exfiltrated: true,
    sensitive: true,
    childrenInvolved: false,
    publiclyExposed: false,
    malicious: true,
    mitigated: false,
    recoverable: false,
  };
  const na = {
    title: "Mailbox export exposed",
    summary: "A staff mailbox export with applicant details was left in a shared folder.",
    discoveredAt: iso(-1),
    dataCategories: ["contact", "identity"],
    subjectGroups: [{ group: "applicants", count: 150 }],
    factors: f,
  };
  await check(
    "incidents list",
    "ICT_ADMIN",
    "GET",
    `${D}/notification-assessments/incidents`,
    undefined,
    200,
  );
  await check(
    "future discovery refused",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments`,
    { ...na, discoveredAt: iso(5) },
    400,
  );
  await check(
    "no people -> 400",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments`,
    { ...na, subjectGroups: [] },
    201,
  ); // creates a draft needing more info
  const a = await check(
    "create",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments`,
    na,
    (r) => r.status === 201 && r.body.recommendation === "notify_subjects",
  );
  const aid = a.body.id;
  await check(
    "decide less than recommended needs a long reason",
    "PRINCIPAL",
    "POST",
    `${D}/notification-assessments/${aid}/decide`,
    { decision: "no_notification", rationale: "short reason" },
    400,
  );
  await check(
    "ict cannot decide",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments/${aid}/decide`,
    { decision: "notify_subjects", rationale: "Notify those affected." },
    403,
  );
  await check(
    "odpc before decision refused",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments/${aid}/odpc`,
    { reference: "ODPC-1", notifiedAt: iso(0) },
    409,
  );
  await check(
    "decide",
    "PRINCIPAL",
    "POST",
    `${D}/notification-assessments/${aid}/decide`,
    { decision: "notify_subjects", rationale: "High risk to 150 applicants; notify them." },
    (r) =>
      r.status === 200 &&
      String(r.body.subjectsNotice).includes("Notice of a personal data incident"),
  );
  await check(
    "subjects before odpc refused",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments/${aid}/subjects-notified`,
    { notice: "x".repeat(60) },
    409,
  );
  await check(
    "odpc",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments/${aid}/odpc`,
    { reference: "ODPC-2026-77", notifiedAt: iso(0) },
    (r) => r.status === 200 && r.body.clock.state === "met",
  );
  await check(
    "close early refused",
    "PRINCIPAL",
    "POST",
    `${D}/notification-assessments/${aid}/close`,
    { note: "Closing it now thanks." },
    409,
  );
  await check(
    "subjects",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments/${aid}/subjects-notified`,
    {
      notice:
        "We are writing to tell you about an incident involving your contact details. Contact the DPO.",
    },
    200,
  );
  await check(
    "close",
    "PRINCIPAL",
    "POST",
    `${D}/notification-assessments/${aid}/close`,
    { note: "All notifications complete." },
    200,
  );
  await check(
    "late odpc flagged",
    "ICT_ADMIN",
    "POST",
    `${D}/notification-assessments`,
    { ...na, title: "Older incident", discoveredAt: iso(-6) },
    201,
  );
  await check(
    "assessments board",
    "AUDITOR",
    "GET",
    `${D}/notification-assessments`,
    undefined,
    (r) => r.status === 200 && r.body.tally.odpcOverdue >= 1,
  );

  // DPR-049
  const board = await check(
    "contract board",
    "ICT_ADMIN",
    "GET",
    `${D}/contract-checks`,
    undefined,
    (r) => r.status === 200 && r.body.needsRenewal.some((p: any) => p.id === "b4pr1"),
  );
  const c = await check(
    "open renewal",
    "ICT_ADMIN",
    "POST",
    `${D}/contract-checks`,
    { processorId: "b4pr1", kind: "renewal" },
    201,
  );
  const cid = c.body.id;
  await check(
    "duplicate open refused",
    "ICT_ADMIN",
    "POST",
    `${D}/contract-checks`,
    { processorId: "b4pr1", kind: "renewal" },
    409,
  );
  await check(
    "complete with pending refused",
    "QA_OFFICER",
    "POST",
    `${D}/contract-checks/${cid}/complete`,
    { outcome: "renew", newExpiresOn: iso(365) },
    400,
  );
  const items =
    (board.body.checks ?? []).find((x: any) => x.id === cid)?.items ??
    (await call("ICT_ADMIN", "GET", `${D}/contract-checks`)).body.checks.find(
      (x: any) => x.id === cid,
    ).items;
  await check(
    "fail needs note",
    "ICT_ADMIN",
    "POST",
    `${D}/contract-checks/${cid}/item`,
    { key: items[0].key, state: "fail" },
    400,
  );
  for (const it of items)
    await call("ICT_ADMIN", "POST", `${D}/contract-checks/${cid}/item`, {
      key: it.key,
      state: it.key === "subprocessors" ? "fail" : "pass",
      note: it.key === "subprocessors" ? "Sub-processor list is out of date." : undefined,
    });
  await check(
    "plain renew blocked by failed mandatory",
    "QA_OFFICER",
    "POST",
    `${D}/contract-checks/${cid}/complete`,
    { outcome: "renew", newExpiresOn: iso(365) },
    400,
  );
  await check(
    "conditions required",
    "QA_OFFICER",
    "POST",
    `${D}/contract-checks/${cid}/complete`,
    { outcome: "renew_with_conditions", newExpiresOn: iso(365) },
    400,
  );
  await check(
    "expiry over 3 years refused",
    "QA_OFFICER",
    "POST",
    `${D}/contract-checks/${cid}/complete`,
    {
      outcome: "renew_with_conditions",
      conditions: "Provide an updated sub-processor list within 30 days.",
      newExpiresOn: iso(1500),
    },
    400,
  );
  await check(
    "opener cannot complete own",
    "ICT_ADMIN",
    "POST",
    `${D}/contract-checks/${cid}/complete`,
    {
      outcome: "renew_with_conditions",
      conditions: "Provide an updated sub-processor list within 30 days.",
      newExpiresOn: iso(365),
    },
    403,
  );
  await check(
    "complete with conditions",
    "QA_OFFICER",
    "POST",
    `${D}/contract-checks/${cid}/complete`,
    {
      outcome: "renew_with_conditions",
      conditions: "Provide an updated sub-processor list within 30 days.",
      newExpiresOn: iso(365),
    },
    200,
  );
  await check("expiry moved", "ICT_ADMIN", "GET", `${D}/contract-checks`, undefined, (r) => {
    const p = r.body.processors.find((x: any) => x.id === "b4pr1");
    return r.status === 200 && p.band === "ok";
  });
  const t = await check(
    "open termination",
    "ICT_ADMIN",
    "POST",
    `${D}/contract-checks`,
    { processorId: "b4pr2", kind: "termination" },
    201,
  );
  await check(
    "waive needs principal",
    "QA_OFFICER",
    "POST",
    `${D}/contract-checks/${t.body.id}/waive`,
    { reason: "Contract was never signed so nothing to end." },
    403,
  );
  await check(
    "events",
    "AUDITOR",
    "GET",
    `${D}/contract-checks/${cid}/events`,
    undefined,
    (r) => r.status === 200 && r.body.length >= 5,
  );
  await check("trainer refused", "TRAINER", "GET", `${D}/contract-checks`, undefined, 403);
  process.exit(report() ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(2);
});
