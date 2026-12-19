// B6 live flows: lawful basis, DPIA, vendors, retention reviews and deletion evidence. Not idempotent.
import { call, check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const B = "/registry-b6-dpr";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const F = (v: number) => ({
  sensitivity: v,
  scale: v,
  vulnerable: v,
  newTech: v,
  automated: v,
  monitoring: v,
  sharing: v,
  crossBorder: v,
  rights: v,
});

async function main() {
  for (const [c, d] of [
    ["applicant_documents", 730],
    ["alumni_contact_log", 1825],
    ["visitor_register", 365],
  ] as const)
    await prisma.retentionRule.upsert({
      where: { recordClass: c },
      create: {
        recordClass: c,
        retainDays: d,
        action: "delete",
        basis: "College retention schedule",
        updatedById: "seed",
      },
      update: {},
    });
  // ---- lawful basis
  await check(
    "lbs: auditor reads",
    "AUDITOR",
    "GET",
    `${B}/basis`,
    undefined,
    ok((b) => b.coverage.total >= 10),
  );
  await check("lbs: auditor cannot draft", "AUDITOR", "POST", `${B}/basis`, {}, 403);
  const good = {
    activity: "Counselling support",
    purpose: "Provide confidential counselling sessions and referrals to students who ask for help",
    basis: "consent",
    basisNote:
      "The student asks for help and signs the consent form; they can withdraw consent at any time by telling the counsellor.",
    dataCategories: ["identity", "contact", "counselling", "health"],
    subjectGroups: ["students"],
  };
  await check(
    "lbs: vague purpose refused",
    "ICT_ADMIN",
    "POST",
    `${B}/basis`,
    { ...good, purpose: "administration" },
    400,
  );
  await check(
    "lbs: consent without withdrawal refused",
    "ICT_ADMIN",
    "POST",
    `${B}/basis`,
    {
      ...good,
      basisNote: "The student signs the consent form when they first meet the counsellor.",
    },
    400,
  );
  await check(
    "lbs: sensitive + legitimate interest refused",
    "ICT_ADMIN",
    "POST",
    `${B}/basis`,
    {
      ...good,
      basis: "legitimate_interest",
      basisNote: "We have a legitimate interest in supporting students who struggle.",
    },
    400,
  );
  const e = await check("lbs: draft", "ICT_ADMIN", "POST", `${B}/basis`, good, 201);
  await check("lbs: duplicate refused", "ICT_ADMIN", "POST", `${B}/basis`, good, 409);
  await check(
    "lbs: owner cannot approve (not a decider)",
    "ICT_ADMIN",
    "POST",
    `${B}/basis/${e.body.id}/approve`,
    {},
    403,
  );
  await check(
    "lbs: purpose check before approval refused",
    "QA_OFFICER",
    "POST",
    `${B}/basis/check-purpose`,
    { activity: "Counselling support", purpose: "counselling sessions", categories: ["identity"] },
    ok((b) => b.allowed === false),
  );
  await check(
    "lbs: principal approves",
    "PRINCIPAL",
    "POST",
    `${B}/basis/${e.body.id}/approve`,
    {},
    200,
  );
  await check(
    "lbs: purpose ok",
    "QA_OFFICER",
    "POST",
    `${B}/basis/check-purpose`,
    {
      activity: "Counselling support",
      purpose: "Provide confidential counselling sessions",
      categories: ["identity", "health"],
    },
    ok((b) => b.allowed === true),
  );
  await check(
    "lbs: extra category refused",
    "QA_OFFICER",
    "POST",
    `${B}/basis/check-purpose`,
    {
      activity: "Counselling support",
      purpose: "Provide confidential counselling sessions",
      categories: ["financial"],
    },
    ok((b) => b.allowed === false && b.extra[0] === "financial"),
  );
  await check(
    "lbs: other purpose refused",
    "QA_OFFICER",
    "POST",
    `${B}/basis/check-purpose`,
    {
      activity: "Counselling support",
      purpose: "Marketing campaign for new programmes",
      categories: ["identity"],
    },
    ok((b) => b.allowed === false),
  );
  await check(
    "lbs: unregistered activity refused",
    "QA_OFFICER",
    "POST",
    `${B}/basis/check-purpose`,
    { activity: "Drone surveillance", purpose: "Watch the campus", categories: [] },
    ok((b) => b.allowed === false),
  );
  await check(
    "lbs: review needs a note",
    "ICT_ADMIN",
    "POST",
    `${B}/basis/${e.body.id}/review`,
    { note: "ok" },
    400,
  );
  await check(
    "lbs: review",
    "ICT_ADMIN",
    "POST",
    `${B}/basis/${e.body.id}/review`,
    { note: "Checked the consent form and the withdrawal route are unchanged." },
    200,
  );
  const reg = await call("AUDITOR", "GET", `${B}/basis`);
  R.push({
    name: "lbs: coverage counts approved",
    ok: reg.body.coverage.covered >= 1 && reg.body.tally.special >= 1,
    detail: JSON.stringify(reg.body.coverage.covered),
  });
  await check(
    "lbs: retire needs reason",
    "PRINCIPAL",
    "POST",
    `${B}/basis/${e.body.id}/retire`,
    { reason: "x" },
    400,
  );

  // ---- DPIA
  await check(
    "dpia: bad factor refused",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/screen`,
    { factors: { ...F(1), scale: 5 } },
    400,
  );
  await check(
    "dpia: screen low",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/screen`,
    { factors: F(0) },
    ok((b) => b.score === 0 && b.dpiaRequired === false),
  );
  await check(
    "dpia: screen high with activity context",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/screen`,
    { factors: F(2), activityId: e.body.id },
    ok((b) => b.dpiaRequired === true && b.triggers.includes("Sensitive personal data")),
  );
  const mit = [
    { text: "Encrypt the counselling notes at rest", reduces: 30, done: true },
    { text: "Quarterly access review by the counselling lead", reduces: 20, done: false },
  ];
  await check(
    "dpia: short description refused",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia`,
    { title: "Counselling case system", description: "short", factors: F(3), mitigations: mit },
    400,
  );
  await check(
    "dpia: bad safeguard refused",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia`,
    {
      title: "Counselling case system",
      description:
        "A confidential case-management system holding counselling notes for students of the college.",
      factors: F(3),
      mitigations: [{ text: "x", reduces: 99, done: true }],
    },
    400,
  );
  const d = await check(
    "dpia: create",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia`,
    {
      title: "Counselling case system",
      description:
        "A confidential case-management system holding counselling notes for students of the college.",
      activityId: e.body.id,
      factors: F(3),
      mitigations: mit,
    },
    ok((b) => b.score === 100 && b.residualScore === 70 && b.residualLevel === "high"),
  );
  await check(
    "dpia: owner cannot approve",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/${d.body.id}/approve`,
    { note: "Fine." },
    403,
  );
  await check(
    "dpia: high with planned safeguards needs a note",
    "PRINCIPAL",
    "POST",
    `${B}/dpia/${d.body.id}/approve`,
    { note: "ok" },
    400,
  );
  await check(
    "dpia: safeguard done lowers residual",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/${d.body.id}/safeguards/1/done`,
    {},
    ok((b) => b.residualScore === 50 && b.residualLevel === "high"),
  );
  await check(
    "dpia: safeguard twice refused",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/${d.body.id}/safeguards/1/done`,
    {},
    409,
  );
  await check(
    "dpia: approve",
    "PRINCIPAL",
    "POST",
    `${B}/dpia/${d.body.id}/approve`,
    { note: "Safeguards in place; reviewed with the counselling lead." },
    200,
  );
  await check(
    "dpia: change needs a note",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/${d.body.id}/change`,
    { change: "new_vendor", note: "x" },
    400,
  );
  await check(
    "dpia: change triggers review",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia/${d.body.id}/change`,
    { change: "new_vendor", note: "A cloud backup supplier will store encrypted copies." },
    200,
  );
  await check(
    "dpia: now review due",
    "AUDITOR",
    "GET",
    `${B}/dpia`,
    undefined,
    ok((b) => b.items.find((i: any) => i.id === d.body.id).status === "review_due"),
  );
  const d2 = await check(
    "dpia: very high create",
    "ICT_ADMIN",
    "POST",
    `${B}/dpia`,
    {
      title: "Face recognition at gate",
      description:
        "Cameras at the main gate match faces of students and visitors against the register.",
      factors: F(3),
      mitigations: [],
    },
    ok((b) => b.residualLevel === "very_high"),
  );
  await check(
    "dpia: deputy cannot approve very high",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${B}/dpia/${d2.body.id}/approve`,
    { note: "x".repeat(70) },
    403,
  );
  await check(
    "dpia: principal needs long note",
    "PRINCIPAL",
    "POST",
    `${B}/dpia/${d2.body.id}/approve`,
    { note: "No." },
    400,
  );
  await check(
    "dpia: refuse",
    "PRINCIPAL",
    "POST",
    `${B}/dpia/${d2.body.id}/refuse`,
    { note: "Not proportionate; use ID cards instead." },
    200,
  );

  // ---- vendors
  const vf = {
    dataSensitivity: 3,
    volume: 3,
    access: 2,
    security: 2,
    location: 3,
    dependency: 1,
    incidents: 0,
  };
  await check(
    "ven: short service refused",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors`,
    {
      name: "CloudSMS Ltd",
      service: "SMS",
      country: "Ireland",
      dataCategories: ["contact"],
      factors: vf,
    },
    400,
  );
  const v = await check(
    "ven: assess",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors`,
    {
      name: "CloudSMS Ltd",
      service: "Sends SMS reminders to applicants and students",
      country: "Ireland",
      dataCategories: ["contact"],
      factors: vf,
    },
    ok((b) => b.riskLevel === "high"),
  );
  await check(
    "ven: duplicate refused",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors`,
    {
      name: "cloudsms ltd",
      service: "Sends SMS reminders to applicants and students",
      country: "Ireland",
      dataCategories: ["contact"],
      factors: vf,
    },
    409,
  );
  await check(
    "ven: approval blocked without DPA",
    "PRINCIPAL",
    "POST",
    `${B}/vendors/${v.body.id}/status`,
    { status: "approved", note: "Needed for reminders." },
    409,
  );
  const clauses = {
    purposeLimited: true,
    security: true,
    breachNotice: true,
    subprocessorConsent: true,
    deletionOnExit: true,
    auditRights: false,
    crossBorderBasis: false,
  };
  await check(
    "ven: abroad needs transfer basis",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/agreements`,
    { kind: "dpa", signedAt: days(-10), expiresAt: days(300), clauses, breachNoticeHours: 24 },
    400,
  );
  await check(
    "ven: breach notice too long",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/agreements`,
    {
      kind: "dpa",
      signedAt: days(-10),
      expiresAt: days(300),
      clauses: { ...clauses, crossBorderBasis: true },
      breachNoticeHours: 96,
    },
    400,
  );
  await check(
    "ven: end before start refused",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/agreements`,
    {
      kind: "dpa",
      signedAt: days(-10),
      expiresAt: days(-20),
      clauses: { ...clauses, crossBorderBasis: true },
      breachNoticeHours: 24,
    },
    400,
  );
  await check(
    "ven: record DPA",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/agreements`,
    {
      kind: "dpa",
      signedAt: days(-10),
      expiresAt: days(300),
      clauses: { ...clauses, crossBorderBasis: true },
      breachNoticeHours: 24,
    },
    201,
  );
  await check(
    "ven: high risk needs audit right",
    "PRINCIPAL",
    "POST",
    `${B}/vendors/${v.body.id}/status`,
    { status: "approved", note: "Needed for reminders." },
    409,
  );
  await check(
    "ven: DPA with audit rights",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/agreements`,
    {
      kind: "dpa",
      signedAt: days(-1),
      expiresAt: days(365),
      clauses: { ...clauses, crossBorderBasis: true, auditRights: true },
      breachNoticeHours: 24,
    },
    201,
  );
  await check(
    "ven: ict admin cannot approve",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/status`,
    { status: "approved", note: "Needed for reminders." },
    403,
  );
  await check(
    "ven: principal approves",
    "PRINCIPAL",
    "POST",
    `${B}/vendors/${v.body.id}/status`,
    { status: "approved", note: "Needed for reminders." },
    200,
  );
  const s = await check(
    "ven: propose subprocessor",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/subprocessors`,
    { name: "Telco Gateway GmbH", service: "Delivers the messages", country: "Germany" },
    201,
  );
  await check(
    "ven: duplicate subprocessor refused",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/subprocessors`,
    { name: "Telco Gateway GmbH", service: "Delivers the messages", country: "Germany" },
    409,
  );
  await check(
    "ven: object needs reason",
    "PRINCIPAL",
    "POST",
    `${B}/subprocessors/${s.body.id}/decide`,
    { status: "objected", note: "" },
    400,
  );
  await check(
    "ven: approve subprocessor",
    "PRINCIPAL",
    "POST",
    `${B}/subprocessors/${s.body.id}/decide`,
    { status: "approved", note: "" },
    200,
  );
  await check(
    "ven: cannot approve twice",
    "PRINCIPAL",
    "POST",
    `${B}/subprocessors/${s.body.id}/decide`,
    { status: "approved", note: "" },
    409,
  );
  await check(
    "ven: reassess lower keeps approved",
    "ICT_ADMIN",
    "POST",
    `${B}/vendors/${v.body.id}/reassess`,
    { factors: { ...vf, dataSensitivity: 1 }, note: "They no longer see message content." },
    200,
  );
  await check(
    "ven: board",
    "AUDITOR",
    "GET",
    `${B}/vendors`,
    undefined,
    ok((b) => b.tally.approved >= 1 && b.items[0].subprocessors.length === 1),
  );

  // ---- retention reviews and deletion evidence
  await check(
    "rvw: schedule",
    "ICT_ADMIN",
    "POST",
    `${B}/reviews/schedule`,
    {},
    ok((b) => b.scheduled >= 1),
  );
  const rv = await call("AUDITOR", "GET", `${B}/reviews`);
  const first = rv.body.items.find((i: any) => i.state !== "completed");
  R.push({ name: "rvw: list has open reviews", ok: !!first, detail: String(rv.body.items.length) });
  await check(
    "rvw: short note refused",
    "ICT_ADMIN",
    "POST",
    `${B}/reviews/${first.id}/complete`,
    { outcome: "keep", note: "ok" },
    400,
  );
  await check(
    "rvw: extend needs legal reason",
    "ICT_ADMIN",
    "POST",
    `${B}/reviews/${first.id}/complete`,
    { outcome: "extend", note: "Checked counts and schedule." },
    400,
  );
  await check(
    "rvw: complete",
    "ICT_ADMIN",
    "POST",
    `${B}/reviews/${first.id}/complete`,
    {
      outcome: "keep",
      note: "Checked the counts against the schedule; nothing is past its period.",
    },
    200,
  );
  await check(
    "rvw: complete twice refused",
    "ICT_ADMIN",
    "POST",
    `${B}/reviews/${first.id}/complete`,
    {
      outcome: "keep",
      note: "Checked the counts against the schedule; nothing is past its period.",
    },
    409,
  );
  await check(
    "rvw: next review created",
    "AUDITOR",
    "GET",
    `${B}/reviews`,
    undefined,
    ok(
      (b) =>
        b.items.filter((i: any) => i.recordClass === first.recordClass && i.state !== "completed")
          .length === 1,
    ),
  );
  const cls = first.recordClass;
  await check(
    "del: unknown class refused",
    "ICT_ADMIN",
    "POST",
    `${B}/deletions`,
    { recordClass: "nonsense", itemCount: 3, method: "row_delete", executedAt: days(-1) },
    400,
  );
  await check(
    "del: future date refused",
    "ICT_ADMIN",
    "POST",
    `${B}/deletions`,
    { recordClass: cls, itemCount: 3, method: "row_delete", executedAt: days(5) },
    400,
  );
  const dl = await check(
    "del: record",
    "ICT_ADMIN",
    "POST",
    `${B}/deletions`,
    {
      recordClass: cls,
      itemCount: 12,
      method: "row_delete",
      executedAt: days(-2),
      backupDays: 5,
      sourceRef: "ticket 41",
    },
    ok((b) => b.digest.length === 64),
  );
  await check(
    "del: list shows in backups + intact",
    "AUDITOR",
    "GET",
    `${B}/deletions`,
    undefined,
    ok((b) => {
      const i = b.items.find((x: any) => x.id === dl.body.id);
      return i.backup.state === "in_backups" && i.intact;
    }),
  );
  await check(
    "del: verify before rollover refused",
    "QA_OFFICER",
    "POST",
    `${B}/deletions/${dl.body.id}/verify`,
    {},
    409,
  );
  const old = await check(
    "del: record old deletion",
    "ICT_ADMIN",
    "POST",
    `${B}/deletions`,
    { recordClass: cls, itemCount: 4, method: "anonymise", executedAt: days(-60) },
    201,
  );
  await check(
    "del: same person cannot verify",
    "ICT_ADMIN",
    "POST",
    `${B}/deletions/${old.body.id}/verify`,
    {},
    409,
  );
  await check(
    "del: other person verifies",
    "QA_OFFICER",
    "POST",
    `${B}/deletions/${old.body.id}/verify`,
    {},
    200,
  );
  await check(
    "del: certificate",
    "AUDITOR",
    "GET",
    `${B}/deletions/${dl.body.id}/certificate`,
    undefined,
    (r) => r.status === 200,
  );
  report();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
