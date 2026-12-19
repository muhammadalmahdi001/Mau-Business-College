// B10 — data-protection governance. DPR-001/002 applicability + DPO appointment, DPR-020 requester authority check,
// DPR-022 exemption catalogue, DPR-023 approved response + coded delivery, DPR-039 breach harm assessment, DPR-043 post-incident review.
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, notify, personMap, type Actor } from "./b9-common.js";
import { transitionRequest } from "./data-subject-service.js";

const db = prisma as any;
export const GOV = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "ICT_ADMIN",
] as const;
export const APPOINTERS = ["SUPER_ADMIN", "PRINCIPAL"] as const;
export const VIEW = [...GOV, "AUDITOR"] as const;
const DAY = 86400000;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export const QUESTIONS: Record<string, { key: string; label: string }[]> = {
  registration: [
    {
      key: "education",
      label: "The institution is an education provider that processes personal data",
    },
    {
      key: "sensitiveLargeScale",
      label: "It processes sensitive data (health, children, biometric) on a large scale",
    },
    {
      key: "usesProcessors",
      label: "It uses third parties (processors) to handle personal data for it",
    },
    { key: "turnoverOverThreshold", label: "Annual turnover is above the regulator's threshold" },
  ],
  dpo: [
    { key: "publicBody", label: "The institution is a public body or performs a public function" },
    {
      key: "systematicMonitoring",
      label: "Core activities involve regular, systematic monitoring of people on a large scale",
    },
    {
      key: "sensitiveLargeScale",
      label: "Core activities involve large-scale processing of sensitive data",
    },
    { key: "childrenData", label: "A large share of learners are children" },
  ],
};
const REQUIRED_IF: Record<string, string[]> = {
  registration: ["education", "sensitiveLargeScale", "turnoverOverThreshold"],
  dpo: ["publicBody", "systematicMonitoring", "sensitiveLargeScale"],
};

export const EXEMPTIONS = [
  { code: "THIRD_PARTY_DATA", label: "Would disclose another person's data", types: ["access"] },
  { code: "LEGAL_PRIVILEGE", label: "Covered by legal privilege", types: ["access"] },
  {
    code: "CRIME_PREVENTION",
    label: "Would prejudice the prevention or detection of crime",
    types: ["access", "erasure", "objection"],
  },
  {
    code: "LEGAL_OBLIGATION",
    label: "We must keep the data to meet a legal obligation",
    types: ["erasure", "restriction", "objection"],
  },
  {
    code: "MANIFESTLY_UNFOUNDED",
    label: "Manifestly unfounded or excessive",
    types: ["access", "correction", "erasure", "restriction", "objection"],
  },
  {
    code: "AUTHORITY_NOT_VERIFIED",
    label: "Identity or authority could not be verified",
    types: ["access", "correction", "erasure", "restriction", "objection"],
  },
];
export const AUTHORITY = [
  "parent_or_guardian",
  "power_of_attorney",
  "court_order",
  "written_consent",
];
export const HARM_KINDS = [
  "identity",
  "contact",
  "academic",
  "financial",
  "health",
  "children",
  "credentials",
];
const SENSITIVE_KINDS = ["financial", "health", "children", "credentials"];

export async function catalogue() {
  return {
    questions: QUESTIONS,
    exemptions: EXEMPTIONS,
    authority: AUTHORITY,
    harmKinds: HARM_KINDS,
  };
}

// ---------------------------------------------------------------- DPR-001 / DPR-002
export async function assess(
  actor: Actor,
  kind: string,
  answers: Record<string, boolean>,
  rationale: string,
) {
  const qs = QUESTIONS[kind];
  if (!qs) fail(400, "Choose which assessment this is.");
  for (const q of qs)
    if (typeof answers[q.key] !== "boolean")
      fail(400, `Answer every question (missing: ${q.label}).`);
  if (rationale.trim().length < 20)
    fail(400, "Explain how you reached the outcome (20+ characters).");
  const outcome = REQUIRED_IF[kind].some((k) => answers[k]) ? "required" : "not_required";
  const r = await db.b10Applicability.create({
    data: { kind, answers, outcome, rationale: rationale.trim(), assessedById: actor.id },
  });
  await audit(actor, "b10.dpr-assess", r.id, { kind, outcome });
  return { id: r.id, outcome };
}
export async function approveAssessment(actor: Actor, id: string) {
  const a = await db.b10Applicability.findUnique({ where: { id } });
  if (!a) fail(404, "Assessment not found.");
  if (a.status !== "draft") fail(409, "Already approved.");
  if (a.assessedById === actor.id)
    fail(403, "You wrote this assessment, so someone else must approve it.");
  const n = await db.b10Applicability.updateMany({
    where: { id, status: "draft" },
    data: {
      status: "approved",
      approvedById: actor.id,
      approvedAt: new Date(),
      reviewDue: new Date(Date.now() + 365 * DAY),
    },
  });
  if (!n.count) fail(409, "Already approved.");
  await audit(actor, "b10.dpr-assess-approve", id, {});
  return { ok: true };
}
export async function assessments() {
  const rows = await db.b10Applicability.findMany({ orderBy: { createdAt: "desc" } });
  const who = await personMap(rows.flatMap((r: any) => [r.assessedById, r.approvedById]));
  const cur: Record<string, string> = {};
  for (const r of [...rows]
    .filter((x: any) => x.status === "approved")
    .sort((a: any, b: any) => +b.approvedAt - +a.approvedAt))
    if (!cur[r.kind]) cur[r.kind] = r.id;
  return rows.map((r: any) => ({
    id: r.id,
    kind: r.kind,
    outcome: r.outcome,
    rationale: r.rationale,
    status: r.status,
    answers: r.answers,
    assessedBy: who.get(r.assessedById)?.name ?? "",
    approvedBy: r.approvedById ? (who.get(r.approvedById)?.name ?? "") : "",
    approvedAt: r.approvedAt,
    reviewDue: r.reviewDue,
    current: cur[r.kind] === r.id,
    reviewOverdue: !!r.reviewDue && r.reviewDue < new Date() && cur[r.kind] === r.id,
  }));
}
export async function appoint(
  actor: Actor,
  userId: string,
  startDate: string,
  note: string,
  regulatorNotifiedAt?: string,
) {
  const dpo = await db.b10Applicability.findFirst({
    where: { kind: "dpo", status: "approved" },
    orderBy: { approvedAt: "desc" },
  });
  if (!dpo) fail(409, "Approve a DPO applicability assessment first.");
  if (userId === actor.id) fail(403, "You cannot appoint yourself.");
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true },
  });
  if (!u || !u.isActive) fail(404, "That user is not active.");
  if (u.role === "ICT_ADMIN")
    fail(
      409,
      "The data protection officer cannot also run the systems they oversee (conflict of interest).",
    );
  if (
    ![
      "SUPER_ADMIN",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "REGISTRAR",
      "QA_OFFICER",
      "AUDITOR",
      "HR_OFFICER",
    ].includes(u.role)
  )
    fail(409, "Choose a senior staff member.");
  const start = new Date(startDate);
  if (Number.isNaN(start.getTime())) fail(400, "Enter the start date.");
  await prisma.$transaction(async (tx: any) => {
    await tx.b10DpoAppointment.updateMany({ where: { endDate: null }, data: { endDate: start } });
    await tx.b10DpoAppointment.create({
      data: {
        userId,
        appointedById: actor.id,
        startDate: start,
        note: note.trim(),
        regulatorNotifiedAt: regulatorNotifiedAt ? new Date(regulatorNotifiedAt) : null,
      },
    });
  });
  await notify([userId], "You were appointed data protection officer", note.trim().slice(0, 200));
  await audit(actor, "b10.dpo-appoint", userId, {});
  return { ok: true, basis: dpo.outcome };
}
export async function appointments() {
  const rows = await db.b10DpoAppointment.findMany({ orderBy: { startDate: "desc" } });
  const who = await personMap(rows.flatMap((r: any) => [r.userId, r.appointedById]));
  const cands = await db.user.findMany({
    where: {
      isActive: true,
      role: {
        in: ["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR", "HR_OFFICER"],
      },
    },
    select: { id: true },
  });
  const cw = await personMap(cands.map((c: any) => c.id));
  return {
    candidates: cands.map((c: any) => ({ id: c.id, name: cw.get(c.id)?.name ?? "" })),
    rows: rows.map((r: any) => ({
      id: r.id,
      name: who.get(r.userId)?.name ?? "",
      appointedBy: who.get(r.appointedById)?.name ?? "",
      startDate: r.startDate,
      endDate: r.endDate,
      active: !r.endDate,
      regulatorNotifiedAt: r.regulatorNotifiedAt,
      note: r.note,
    })),
  };
}

// ---------------------------------------------------------------- DPR-020 / 022 / 023
export async function requests() {
  const rows = await db.dataRequest.findMany({
    orderBy: { dueAt: "asc" },
    take: 200,
    include: { user: { select: { email: true } } },
  });
  const ids = rows.map((r: any) => r.id);
  const checks = new Map<string, any>(
    (await db.b10RequestCheck.findMany({ where: { requestId: { in: ids } } })).map((c: any) => [
      c.requestId,
      c,
    ]),
  );
  const resp = new Map<string, any>(
    (await db.b10RequestResponse.findMany({ where: { requestId: { in: ids } } })).map((c: any) => [
      c.requestId,
      c,
    ]),
  );
  return rows.map((r: any) => {
    const c = checks.get(r.id),
      p = resp.get(r.id);
    return {
      id: r.id,
      type: r.type,
      details: r.details ?? "",
      status: r.status,
      dueAt: r.dueAt,
      requester: r.user.email,
      check: c
        ? {
            outcome: c.outcome,
            onBehalf: c.onBehalf,
            actingName: c.actingName,
            relationship: c.relationship,
            authorityKind: c.authorityKind,
            authorityRef: c.authorityRef,
            note: c.note,
          }
        : null,
      response: p
        ? {
            status: p.status,
            summary: p.summary,
            exemptionCode: p.exemptionCode,
            exemptionNote: p.exemptionNote,
            draftedById: p.draftedById,
            opened: !!p.openedAt,
            tokenExpires: p.tokenExpires,
          }
        : null,
    };
  });
}
export async function verifyRequester(
  actor: Actor,
  requestId: string,
  b: {
    onBehalf: boolean;
    actingName?: string;
    relationship?: string;
    authorityKind?: string;
    authorityRef?: string;
    outcome: string;
    note?: string;
  },
) {
  const r = await db.dataRequest.findUnique({ where: { id: requestId } });
  if (!r) fail(404, "Request not found.");
  if (["completed", "rejected"].includes(r.status)) fail(409, "This request is closed.");
  if (!["verified", "failed"].includes(b.outcome)) fail(400, "Choose verified or failed.");
  if (b.onBehalf) {
    if ((b.actingName ?? "").trim().length < 3) fail(400, "Enter the name of the person acting.");
    if ((b.relationship ?? "").trim().length < 3)
      fail(400, "Say how they are related to the data subject.");
    if (!AUTHORITY.includes(b.authorityKind ?? ""))
      fail(400, "Choose the kind of authority shown.");
    if ((b.authorityRef ?? "").trim().length < 3)
      fail(400, "Enter the reference of the document seen.");
  }
  if (b.outcome === "failed" && (b.note ?? "").trim().length < 10)
    fail(400, "Say why the check failed (10+ characters).");
  if (await db.b10RequestResponse.findUnique({ where: { requestId } }))
    fail(409, "A response has already been drafted for this request.");
  const data = {
    onBehalf: b.onBehalf,
    actingName: b.actingName?.trim() ?? "",
    relationship: b.relationship?.trim() ?? "",
    authorityKind: b.onBehalf ? b.authorityKind! : "",
    authorityRef: b.authorityRef?.trim() ?? "",
    outcome: b.outcome,
    note: b.note?.trim() ?? "",
    verifiedById: actor.id,
  };
  await db.b10RequestCheck.upsert({
    where: { requestId },
    create: { requestId, ...data },
    update: data,
  });
  await audit(actor, "b10.dpr-verify", requestId, { outcome: b.outcome, onBehalf: b.onBehalf });
  return { ok: true };
}
export async function draft(
  actor: Actor,
  requestId: string,
  summary: string,
  exemptionCode?: string,
  exemptionNote?: string,
) {
  const r = await db.dataRequest.findUnique({ where: { id: requestId } });
  if (!r) fail(404, "Request not found.");
  if (["completed", "rejected"].includes(r.status)) fail(409, "This request is closed.");
  const chk = await db.b10RequestCheck.findUnique({ where: { requestId } });
  if (!chk) fail(409, "Verify who is asking before drafting a response.");
  if (await db.b10RequestResponse.findUnique({ where: { requestId } }))
    fail(409, "A response already exists for this request.");
  if (summary.trim().length < 10) fail(400, "Write the response (10+ characters).");
  let code: string | null = exemptionCode || null;
  if (chk.outcome === "failed") {
    if (code !== "AUTHORITY_NOT_VERIFIED")
      fail(
        409,
        "The identity check failed, so the only possible response is a refusal on that ground.",
      );
  }
  if (code) {
    const ex = EXEMPTIONS.find((e) => e.code === code);
    if (!ex) fail(400, "Choose an exemption from the list.");
    if (!ex.types.includes(r.type))
      fail(409, `That exemption does not apply to a ${r.type} request.`);
    if ((exemptionNote ?? "").trim().length < 20)
      fail(400, "Explain how the exemption applies (20+ characters).");
  }
  const row = await db.b10RequestResponse.create({
    data: {
      requestId,
      summary: summary.trim(),
      exemptionCode: code,
      exemptionNote: (exemptionNote ?? "").trim(),
      draftedById: actor.id,
    },
  });
  if (r.status === "received") await transitionRequest(requestId, actor.id, "in_progress");
  await audit(actor, "b10.dpr-draft", requestId, { refusal: !!code });
  return { id: row.id };
}
export async function approveResponse(
  actor: Actor,
  requestId: string,
  approve: boolean,
  note: string,
) {
  const p = await db.b10RequestResponse.findUnique({ where: { requestId } });
  if (!p) fail(404, "No response drafted.");
  if (p.status !== "drafted") fail(409, `This response is already ${p.status}.`);
  if (p.draftedById === actor.id)
    fail(403, "You drafted this response, so someone else must approve it.");
  if (!approve) {
    if (note.trim().length < 10) fail(400, "Say why it is sent back (10+ characters).");
    await db.b10RequestResponse.delete({ where: { requestId } });
    await notify([p.draftedById], "Response sent back", note.trim().slice(0, 200));
    return { status: "returned" };
  }
  const n = await db.b10RequestResponse.updateMany({
    where: { requestId, status: "drafted" },
    data: { status: "approved", approvedById: actor.id, approvedAt: new Date() },
  });
  if (!n.count) fail(409, "Someone else just decided this.");
  await audit(actor, "b10.dpr-approve", requestId, {});
  return { status: "approved" };
}
export async function release(actor: Actor, requestId: string) {
  const p = await db.b10RequestResponse.findUnique({ where: { requestId } });
  if (!p) fail(404, "No response drafted.");
  if (p.status !== "approved")
    fail(
      409,
      p.status === "released" ? "Already released." : "Only an approved response can be released.",
    );
  const r = await db.dataRequest.findUnique({ where: { id: requestId } });
  const code = randomBytes(4).toString("hex").toUpperCase();
  const expires = new Date(Date.now() + 7 * DAY);
  const n = await db.b10RequestResponse.updateMany({
    where: { requestId, status: "approved" },
    data: {
      status: "released",
      releasedAt: new Date(),
      tokenHash: sha(code),
      tokenExpires: expires,
    },
  });
  if (!n.count) fail(409, "Already released.");
  await transitionRequest(
    requestId,
    actor.id,
    p.exemptionCode ? "rejected" : "completed",
    p.exemptionCode
      ? `Refused: ${p.exemptionCode}. ${p.exemptionNote}`
      : "Response released through the secure delivery.",
  );
  await notify(
    [r.userId],
    "Your data request response is ready",
    "Sign in and open it under 'My data request responses'. You will need the code the college gives you in person or by phone. It expires in 7 days.",
  );
  await audit(actor, "b10.dpr-release", requestId, {});
  return { code, expires };
}
export async function mine(actor: Actor) {
  const reqs = await db.dataRequest.findMany({
    where: { userId: actor.id },
    select: { id: true, type: true, createdAt: true },
  });
  const rs = await db.b10RequestResponse.findMany({
    where: { requestId: { in: reqs.map((x: any) => x.id) }, status: "released" },
  });
  return rs.map((p: any) => ({
    requestId: p.requestId,
    type: reqs.find((x: any) => x.id === p.requestId)?.type,
    releasedAt: p.releasedAt,
    expires: p.tokenExpires,
    opened: !!p.openedAt,
    expired: !!p.tokenExpires && p.tokenExpires < new Date(),
  }));
}
export async function deliver(actor: Actor, requestId: string, code: string) {
  const r = await db.dataRequest.findUnique({ where: { id: requestId } });
  if (!r || r.userId !== actor.id) fail(403, "This response is not addressed to you.");
  const p = await db.b10RequestResponse.findUnique({ where: { requestId } });
  if (!p || p.status !== "released") fail(404, "No response is available.");
  if (p.tokenExpires < new Date())
    fail(410, "This code has expired. Ask the college to release it again.");
  if (p.openedAt) fail(409, "This response was already opened.");
  if (sha(code.trim().toUpperCase()) !== p.tokenHash) fail(403, "That code is not right.");
  const n = await db.b10RequestResponse.updateMany({
    where: { requestId, openedAt: null },
    data: { openedAt: new Date() },
  });
  if (!n.count) fail(409, "This response was already opened.");
  await audit(actor, "b10.dpr-delivered", requestId, {});
  return {
    type: r.type,
    summary: p.summary,
    refused: !!p.exemptionCode,
    reason: p.exemptionCode ? EXEMPTIONS.find((e) => e.code === p.exemptionCode)?.label : null,
    explanation: p.exemptionNote,
  };
}
export async function reissue(actor: Actor, requestId: string) {
  const p = await db.b10RequestResponse.findUnique({ where: { requestId } });
  if (!p || p.status !== "released") fail(409, "Nothing to reissue.");
  if (p.openedAt) fail(409, "The learner already opened it.");
  const code = randomBytes(4).toString("hex").toUpperCase();
  await db.b10RequestResponse.update({
    where: { requestId },
    data: { tokenHash: sha(code), tokenExpires: new Date(Date.now() + 7 * DAY) },
  });
  await audit(actor, "b10.dpr-reissue", requestId, {});
  return { code };
}

// ---------------------------------------------------------------- DPR-039 / DPR-043
export async function incidents() {
  const rows = await db.securityIncident.findMany({ orderBy: { detectedAt: "desc" }, take: 100 });
  const ids = rows.map((r: any) => r.id);
  const h = new Map<string, any>(
    (await db.b10HarmAssessment.findMany({ where: { incidentId: { in: ids } } })).map((x: any) => [
      x.incidentId,
      x,
    ]),
  );
  const v = new Map<string, any>(
    (await db.b10IncidentReview.findMany({ where: { incidentId: { in: ids } } })).map((x: any) => [
      x.incidentId,
      x,
    ]),
  );
  return rows.map((r: any) => ({
    id: r.id,
    ref: r.ref,
    title: r.title,
    status: r.status,
    severity: r.severity,
    affectsPersonalData: r.affectsPersonalData,
    detectedAt: r.detectedAt,
    notifyRegulatorBy: r.notifyRegulatorBy,
    regulatorNotifiedAt: r.regulatorNotifiedAt,
    harm: h.get(r.id)
      ? {
          score: h.get(r.id).score,
          outcome: h.get(r.id).outcome,
          likelihood: h.get(r.id).likelihood,
          severity: h.get(r.id).severity,
          subjects: h.get(r.id).subjects,
          dataKinds: h.get(r.id).dataKinds,
        }
      : null,
    review: v.get(r.id)
      ? {
          status: v.get(r.id).status,
          rootCause: v.get(r.id).rootCause,
          whatWorked: v.get(r.id).whatWorked,
          whatFailed: v.get(r.id).whatFailed,
          actions: v.get(r.id).actions,
          authorId: v.get(r.id).authorId,
        }
      : null,
  }));
}
export async function harm(
  actor: Actor,
  incidentId: string,
  b: {
    likelihood: number;
    severity: number;
    subjects: number;
    dataKinds: string[];
    mitigations: string;
  },
) {
  const i = await db.securityIncident.findUnique({ where: { id: incidentId } });
  if (!i) fail(404, "Incident not found.");
  if (!i.affectsPersonalData)
    fail(
      409,
      "This incident is not marked as involving personal data, so there is no harm to assess.",
    );
  if (i.status === "closed") fail(409, "This incident is closed.");
  if (!(b.likelihood >= 1 && b.likelihood <= 5 && b.severity >= 1 && b.severity <= 5))
    fail(400, "Likelihood and severity are 1 to 5.");
  if (!Number.isInteger(b.subjects) || b.subjects < 0)
    fail(400, "Enter how many people may be affected.");
  if (!b.dataKinds.length || b.dataKinds.some((k) => !HARM_KINDS.includes(k)))
    fail(400, "Choose the kinds of data involved.");
  if (b.mitigations.trim().length < 10)
    fail(400, "Describe what has been done to reduce the harm (10+ characters).");
  const score =
    b.likelihood * b.severity +
    (b.subjects >= 100 ? 5 : b.subjects >= 10 ? 2 : 0) +
    2 * b.dataKinds.filter((k) => SENSITIVE_KINDS.includes(k)).length;
  const outcome =
    score >= 15 ? "notify_regulator" : score >= 8 ? "notify_subjects" : "internal_only";
  const data = {
    likelihood: b.likelihood,
    severity: b.severity,
    subjects: b.subjects,
    dataKinds: b.dataKinds,
    mitigations: b.mitigations.trim(),
    score,
    outcome,
    assessedById: actor.id,
  };
  await db.b10HarmAssessment.upsert({
    where: { incidentId },
    create: { incidentId, ...data },
    update: data,
  });
  if (outcome === "notify_regulator" && !i.notifyRegulatorBy)
    await db.securityIncident.update({
      where: { id: incidentId },
      data: { notifyRegulatorBy: new Date(+i.detectedAt + 72 * 3600000) },
    });
  if (outcome === "notify_regulator") {
    const t = await db.user.findMany({
      where: { role: { in: ["PRINCIPAL", "SUPER_ADMIN"] }, isActive: true },
      select: { id: true },
    });
    await notify(
      t.map((u: any) => u.id),
      `Regulator notification needed: ${i.ref}`,
      `Harm score ${score}.`,
    );
  }
  await audit(actor, "b10.dpr-harm", incidentId, { score, outcome });
  return { score, outcome };
}
export async function saveReview(
  actor: Actor,
  incidentId: string,
  b: {
    rootCause: string;
    whatWorked: string;
    whatFailed: string;
    actions: { text: string; owner: string; due: string }[];
  },
) {
  const i = await db.securityIncident.findUnique({ where: { id: incidentId } });
  if (!i) fail(404, "Incident not found.");
  if (!["recovered", "closed"].includes(i.status))
    fail(409, "A review can start once the incident is recovered or closed.");
  for (const k of ["rootCause", "whatWorked", "whatFailed"] as const)
    if ((b[k] ?? "").trim().length < 10)
      fail(400, "Fill in root cause, what worked and what failed (10+ characters each).");
  if (
    !b.actions.length ||
    b.actions.some(
      (a) =>
        a.text.trim().length < 5 ||
        a.owner.trim().length < 2 ||
        Number.isNaN(new Date(a.due).getTime()),
    )
  )
    fail(400, "Add at least one action, each with a description, an owner and a due date.");
  const ex = await db.b10IncidentReview.findUnique({ where: { incidentId } });
  if (ex?.status === "signed_off") fail(409, "This review is signed off and cannot be changed.");
  const data = {
    rootCause: b.rootCause.trim(),
    whatWorked: b.whatWorked.trim(),
    whatFailed: b.whatFailed.trim(),
    actions: b.actions.map((a) => ({ text: a.text.trim(), owner: a.owner.trim(), due: a.due })),
  };
  if (ex) await db.b10IncidentReview.update({ where: { incidentId }, data });
  else await db.b10IncidentReview.create({ data: { incidentId, ...data, authorId: actor.id } });
  await audit(actor, "b10.dpr-review-save", incidentId, {});
  return { ok: true };
}
export async function signOffReview(actor: Actor, incidentId: string) {
  const v = await db.b10IncidentReview.findUnique({ where: { incidentId } });
  if (!v) fail(404, "No review to sign off.");
  if (v.status === "signed_off") fail(409, "Already signed off.");
  if (v.authorId === actor.id)
    fail(403, "You wrote this review, so someone else must sign it off.");
  const n = await db.b10IncidentReview.updateMany({
    where: { incidentId, status: "draft" },
    data: { status: "signed_off", signedOffById: actor.id, signedOffAt: new Date() },
  });
  if (!n.count) fail(409, "Already signed off.");
  await db.securityIncident.update({
    where: { id: incidentId },
    data: {
      rootCause: v.rootCause,
      lessons: `${v.whatFailed}\nActions: ${(v.actions as any[]).map((a) => a.text).join("; ")}`,
    },
  });
  await audit(actor, "b10.dpr-review-signoff", incidentId, {});
  return { ok: true };
}

// ---------------------------------------------------------------- B11 / DPR-032 backup-expiry coordination
// Erased or expired data can still sit in backups. Each backup set has an expiry; every erasure is flagged until every
// backup taken on or before the erasure has expired or been destroyed. A restore of a flagged backup must re-apply the erasure.
const HOLD_KINDS = ["erasure", "retention_expiry"];
const live = (b: any, now: Date) => !b.destroyedAt && b.expiresAt > now;
export async function registerBackup(
  actor: Actor,
  b: { label: string; location: string; takenAt: string; retentionDays: number },
) {
  if (b.label.trim().length < 3) fail(400, "Name the backup (3+ characters).");
  const taken = new Date(b.takenAt);
  if (Number.isNaN(taken.getTime())) fail(400, "Enter the date the backup was taken.");
  if (taken.getTime() > Date.now() + 60000) fail(400, "A backup cannot be taken in the future.");
  if (!Number.isInteger(b.retentionDays) || b.retentionDays < 1 || b.retentionDays > 3650)
    fail(400, "Retention must be 1 to 3650 days.");
  const row = await db.b11BackupSet.create({
    data: {
      label: b.label.trim(),
      location: b.location.trim(),
      takenAt: taken,
      retentionDays: b.retentionDays,
      expiresAt: new Date(taken.getTime() + b.retentionDays * DAY),
      createdById: actor.id,
    },
  });
  await audit(actor, "b11.backup-register", row.id, { retentionDays: b.retentionDays });
  return { id: row.id, expiresAt: row.expiresAt };
}
async function holdView(h: any, sets: any[], now: Date) {
  const containing = sets.filter((s) => s.takenAt <= h.erasedAt && live(s, now));
  return {
    id: h.id,
    kind: h.kind,
    subjectRef: h.subjectRef,
    requestId: h.requestId,
    erasedAt: h.erasedAt,
    note: h.note,
    status: h.status,
    clearedAt: h.clearedAt,
    clearedNote: h.clearedNote,
    stillInBackups: containing.map((s) => ({ id: s.id, label: s.label, expiresAt: s.expiresAt })),
    clearsOn: containing.length ? new Date(Math.max(...containing.map((s) => +s.expiresAt))) : null,
    mustRestrictRestore: h.status === "flagged" && containing.length > 0,
  };
}
export async function backups() {
  const now = new Date();
  const sets = await db.b11BackupSet.findMany({ orderBy: { takenAt: "desc" } });
  const holds = await db.b11BackupHold.findMany({ where: { status: "flagged" } });
  const who = await personMap(sets.flatMap((s: any) => [s.createdById, s.destroyedById]));
  return sets.map((s: any) => ({
    id: s.id,
    label: s.label,
    location: s.location,
    takenAt: s.takenAt,
    retentionDays: s.retentionDays,
    expiresAt: s.expiresAt,
    state: s.destroyedAt ? "destroyed" : s.expiresAt > now ? "active" : "expired",
    flaggedErasures: holds.filter((h: any) => s.takenAt <= h.erasedAt && live(s, now)).length,
    registeredBy: who.get(s.createdById)?.name ?? "",
    destroyedBy: s.destroyedById ? (who.get(s.destroyedById)?.name ?? "") : "",
    destroyNote: s.destroyNote,
  }));
}
export async function flagHold(
  actor: Actor,
  b: { kind: string; subjectRef: string; requestId?: string; erasedAt?: string; note?: string },
) {
  if (!HOLD_KINDS.includes(b.kind)) fail(400, "Choose erasure or retention expiry.");
  if (b.subjectRef.trim().length < 5)
    fail(400, "Say what was erased (5+ characters). Do not paste the erased data itself.");
  const erased = b.erasedAt ? new Date(b.erasedAt) : new Date();
  if (Number.isNaN(erased.getTime())) fail(400, "Enter the date of the erasure.");
  if (erased.getTime() > Date.now() + 60000) fail(400, "The erasure date cannot be in the future.");
  if (b.requestId) {
    const r = await db.dataRequest.findUnique({ where: { id: b.requestId } });
    if (!r) fail(404, "That data request does not exist.");
    if (r.type !== "erasure") fail(409, "Only an erasure request can be flagged against backups.");
    if (await db.b11BackupHold.findFirst({ where: { requestId: b.requestId } }))
      fail(409, "This request is already flagged.");
  }
  const now = new Date();
  const sets = await db.b11BackupSet.findMany();
  const row = await db.b11BackupHold.create({
    data: {
      kind: b.kind,
      subjectRef: b.subjectRef.trim(),
      requestId: b.requestId || null,
      erasedAt: erased,
      note: (b.note ?? "").trim(),
      createdById: actor.id,
    },
  });
  const view = await holdView(row, sets, now);
  if (!view.stillInBackups.length) {
    await db.b11BackupHold.update({
      where: { id: row.id },
      data: {
        status: "cleared",
        clearedAt: now,
        clearedNote: "No live backup was taken on or before the erasure.",
      },
    });
    view.status = "cleared";
  }
  await audit(actor, "b11.backup-flag", row.id, {
    kind: b.kind,
    backups: view.stillInBackups.length,
  });
  return view;
}
export async function holds() {
  const now = new Date();
  const sets = await db.b11BackupSet.findMany();
  const rows = await db.b11BackupHold.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
  const done = await db.dataRequest.findMany({
    where: { type: "erasure", status: "completed" },
    select: { id: true, details: true, completedAt: true },
  });
  const flagged = new Set(rows.map((r: any) => r.requestId).filter(Boolean));
  return {
    rows: await Promise.all(rows.map((h: any) => holdView(h, sets, now))),
    unflagged: done
      .filter((d: any) => !flagged.has(d.id))
      .map((d: any) => ({ id: d.id, details: d.details ?? "", completedAt: d.completedAt })),
  };
}
export async function reconcileHolds(actor: Actor) {
  const now = new Date();
  const sets = await db.b11BackupSet.findMany();
  const rows = await db.b11BackupHold.findMany({ where: { status: "flagged" } });
  let cleared = 0;
  for (const h of rows) {
    if (sets.some((s: any) => s.takenAt <= h.erasedAt && live(s, now))) continue;
    const n = await db.b11BackupHold.updateMany({
      where: { id: h.id, status: "flagged" },
      data: {
        status: "cleared",
        clearedAt: now,
        clearedNote: "Every backup taken before the erasure has expired or been destroyed.",
      },
    });
    cleared += n.count;
  }
  await audit(actor, "b11.backup-reconcile", "sweep", { cleared });
  return { cleared, stillFlagged: rows.length - cleared };
}
export async function destroyBackup(actor: Actor, id: string, note: string) {
  const s = await db.b11BackupSet.findUnique({ where: { id } });
  if (!s) fail(404, "Backup not found.");
  if (s.destroyedAt) fail(409, "Already destroyed.");
  if (s.createdById === actor.id)
    fail(403, "You registered this backup, so someone else must record its destruction.");
  if (note.trim().length < 10) fail(400, "Say how and where it was destroyed (10+ characters).");
  const n = await db.b11BackupSet.updateMany({
    where: { id, destroyedAt: null },
    data: { destroyedAt: new Date(), destroyedById: actor.id, destroyNote: note.trim() },
  });
  if (!n.count) fail(409, "Already destroyed.");
  await audit(actor, "b11.backup-destroy", id, {});
  return reconcileHolds(actor);
}
export async function restoreCheck(id: string) {
  const s = await db.b11BackupSet.findUnique({ where: { id } });
  if (!s) fail(404, "Backup not found.");
  const now = new Date();
  const hs = await db.b11BackupHold.findMany({
    where: { status: "flagged", erasedAt: { gte: s.takenAt } },
  });
  return {
    backup: s.label,
    live: live(s, now),
    reapply: live(s, now)
      ? hs.map((h: any) => ({ id: h.id, subjectRef: h.subjectRef, erasedAt: h.erasedAt }))
      : [],
    instruction:
      live(s, now) && hs.length
        ? "Restoring this backup would bring back erased data. Re-apply every listed erasure straight after the restore."
        : "No erasure needs to be re-applied.",
  };
}
