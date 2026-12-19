// B9 — internal audit desk: control library (AUD-004), evidence requests and review (AUD-005/006),
// findings verified by someone other than the owner (AUD-010), versioned reports (AUD-015), closure history (AUD-016).
import { prisma } from "./prisma.js";
import { audit as log, fail, notify, personMap, type Actor } from "./b9-common.js";

const AUDIT_ROLES = ["AUDITOR", "SUPER_ADMIN"];
const CONTROL_WRITERS = ["AUDITOR", "QA_OFFICER", "SUPER_ADMIN"];
const SEVERITIES = ["low", "medium", "high"];
const FREQ = ["monthly", "quarterly", "termly", "annual", "ad_hoc"];
const NEXT: Record<string, string> = { planning: "fieldwork", fieldwork: "reporting" };
const NON_STAFF = ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER", "EXTERNAL_EXAMINER", "OBSERVER"];

async function ev(auditId: string, actorId: string, action: string, note = "") {
  await prisma.b9AuditEvent.create({ data: { auditId, actorId, action, note } });
}
async function loadAudit(id: string) {
  const a = await prisma.b9Audit.findUnique({ where: { id } });
  if (!a) fail(404, "Audit not found.");
  return a;
}
function lead(actor: Actor, a: { leadId: string }) {
  if (a.leadId !== actor.id) fail(403, "Only the lead auditor of this audit can do that.");
}
const open = (a: { status: string }) => {
  if (a.status === "closed") fail(409, "This audit is closed.");
};

// ---- controls
export async function createControl(
  actor: Actor,
  i: {
    code: string;
    title: string;
    area: string;
    objective: string;
    procedure: string;
    frequency?: string;
  },
) {
  if (!CONTROL_WRITERS.includes(actor.role))
    fail(403, "Only auditors and quality staff can edit the control library.");
  const code = i.code.trim().toUpperCase();
  if (!/^[A-Z]{2,6}-\d{1,4}$/.test(code)) fail(400, "Control code looks like FIN-012.");
  if (i.title.trim().length < 5 || i.objective.trim().length < 10 || i.procedure.trim().length < 10)
    fail(400, "Title, objective and test procedure must all be filled in properly.");
  const frequency = i.frequency ?? "annual";
  if (!FREQ.includes(frequency)) fail(400, "Choose how often the control is tested.");
  if (await prisma.b9AuditControl.findUnique({ where: { code } }))
    fail(409, `Control ${code} already exists.`);
  const c = await prisma.b9AuditControl.create({
    data: {
      code,
      title: i.title.trim(),
      area: i.area.trim() || "General",
      objective: i.objective.trim(),
      procedure: i.procedure.trim(),
      frequency,
      createdById: actor.id,
    },
  });
  return c.id;
}
export async function listControls(actor: Actor, q: string) {
  if (![...CONTROL_WRITERS, "PRINCIPAL", "DEPUTY_PRINCIPAL"].includes(actor.role))
    fail(403, "Not available to your role.");
  const rows = await prisma.b9AuditControl.findMany({
    where: q
      ? {
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            { title: { contains: q, mode: "insensitive" } },
            { area: { contains: q, mode: "insensitive" } },
          ],
        }
      : {},
    orderBy: { code: "asc" },
    take: 200,
  });
  return rows;
}
export async function setControlActive(actor: Actor, id: string, active: boolean) {
  if (!CONTROL_WRITERS.includes(actor.role))
    fail(403, "Only auditors and quality staff can edit the control library.");
  await prisma.b9AuditControl.update({ where: { id }, data: { active } });
  return { ok: true };
}

// ---- audits
export async function createAudit(actor: Actor, i: { title: string; scope: string }) {
  if (!AUDIT_ROLES.includes(actor.role)) fail(403, "Only auditors can open an audit.");
  if (i.title.trim().length < 5 || i.scope.trim().length < 10)
    fail(400, "Give the audit a title and describe its scope.");
  const a = await prisma.b9Audit.create({
    data: { title: i.title.trim(), scope: i.scope.trim(), leadId: actor.id },
  });
  await ev(a.id, actor.id, "opened");
  return a.id;
}
export async function listAudits(actor: Actor) {
  const mineOnly = actor.role === "AUDITOR";
  const rows = await prisma.b9Audit.findMany({
    where: mineOnly ? { leadId: actor.id } : {},
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  if (
    !AUDIT_ROLES.includes(actor.role) &&
    !["PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "BOARD_MEMBER"].includes(actor.role)
  )
    fail(403, "Not available to your role.");
  const ids = rows.map((r) => r.id);
  const [fs, es] = await Promise.all([
    prisma.b9AuditFinding.findMany({ where: { auditId: { in: ids } } }),
    prisma.b9AuditEvidenceRequest.findMany({ where: { auditId: { in: ids } } }),
  ]);
  const names = await personMap(rows.map((r) => r.leadId));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    scope: r.scope,
    status: r.status,
    lead: names.get(r.leadId)?.name ?? "Unknown user",
    startedAt: r.startedAt.toISOString(),
    closedAt: r.closedAt?.toISOString() ?? null,
    findings: fs.filter((f) => f.auditId === r.id).length,
    unverified: fs.filter((f) => f.auditId === r.id && f.status !== "verified").length,
    evidenceOutstanding: es.filter(
      (e) => e.auditId === r.id && ["requested", "provided"].includes(e.status),
    ).length,
  }));
}
export async function advance(actor: Actor, id: string) {
  const a = await loadAudit(id);
  lead(actor, a);
  open(a);
  const to = NEXT[a.status];
  if (!to) fail(409, "Use 'Close audit' to finish an audit that is in reporting.");
  await prisma.b9Audit.update({ where: { id }, data: { status: to } });
  await ev(id, actor.id, `moved to ${to}`);
  return { status: to };
}

export async function auditDetail(actor: Actor, id: string) {
  const a = await loadAudit(id);
  const isLead = a.leadId === actor.id;
  if (
    !isLead &&
    !["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "BOARD_MEMBER"].includes(
      actor.role,
    )
  )
    fail(403, "You cannot see this audit.");
  const [evid, findings, events, reports, controls] = await Promise.all([
    prisma.b9AuditEvidenceRequest.findMany({
      where: { auditId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.b9AuditFinding.findMany({ where: { auditId: id }, orderBy: { createdAt: "asc" } }),
    prisma.b9AuditEvent.findMany({ where: { auditId: id }, orderBy: { createdAt: "asc" } }),
    prisma.b9AuditReport.findMany({
      where: { auditId: id },
      orderBy: { version: "desc" },
      select: { id: true, version: true, createdAt: true, generatedById: true },
    }),
    prisma.b9AuditControl.findMany({ select: { id: true, code: true, title: true } }),
  ]);
  const names = await personMap([
    a.leadId,
    ...evid.flatMap((e) => [e.ownerId, e.reviewedById]),
    ...findings.flatMap((f) => [f.ownerId, f.verifiedById]),
    ...events.map((e) => e.actorId),
    ...reports.map((r) => r.generatedById),
  ]);
  const ctl = new Map(controls.map((c) => [c.id, `${c.code} ${c.title}`]));
  const nm = (x: string | null) => (x ? (names.get(x)?.name ?? "Unknown user") : "");
  return {
    id: a.id,
    title: a.title,
    scope: a.scope,
    status: a.status,
    lead: nm(a.leadId),
    isLead,
    closureNote: a.closureNote,
    closedAt: a.closedAt?.toISOString() ?? null,
    evidence: evid.map((e) => ({
      id: e.id,
      control: e.controlId ? (ctl.get(e.controlId) ?? "") : "",
      owner: nm(e.ownerId),
      description: e.description,
      dueDate: e.dueDate.toISOString(),
      status: e.status,
      evidenceUrl: e.evidenceUrl,
      response: e.response,
      reviewNote: e.reviewNote,
      overdue: ["requested"].includes(e.status) && e.dueDate.getTime() < Date.now(),
    })),
    findings: findings.map((f) => ({
      id: f.id,
      control: f.controlId ? (ctl.get(f.controlId) ?? "") : "",
      title: f.title,
      detail: f.detail,
      severity: f.severity,
      owner: nm(f.ownerId),
      status: f.status,
      actionNote: f.actionNote,
      verifyNote: f.verifyNote,
      verifiedBy: nm(f.verifiedById),
    })),
    reports: reports.map((r) => ({
      id: r.id,
      version: r.version,
      by: nm(r.generatedById),
      at: r.createdAt.toISOString(),
    })),
    history: events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: nm(e.actorId),
      at: e.createdAt.toISOString(),
    })),
  };
}

// ---- evidence
export async function requestEvidence(
  actor: Actor,
  auditId: string,
  i: { ownerId: string; controlId?: string | null; description: string; dueDate: string },
) {
  const a = await loadAudit(auditId);
  lead(actor, a);
  open(a);
  if (a.status === "planning") fail(409, "Move the audit to fieldwork before requesting evidence.");
  if (i.description.trim().length < 10) fail(400, "Describe exactly what evidence you need.");
  const due = new Date(i.dueDate);
  if (Number.isNaN(due.getTime()) || due.getTime() < Date.now())
    fail(400, "The due date must be in the future.");
  const owner = (await personMap([i.ownerId])).get(i.ownerId);
  if (!owner || NON_STAFF.includes(owner.role))
    fail(404, "Choose a member of staff to supply the evidence.");
  if (i.ownerId === actor.id) fail(400, "You cannot request evidence from yourself.");
  if (i.controlId && !(await prisma.b9AuditControl.findUnique({ where: { id: i.controlId } })))
    fail(404, "That control does not exist.");
  const r = await prisma.b9AuditEvidenceRequest.create({
    data: {
      auditId,
      ownerId: i.ownerId,
      controlId: i.controlId ?? null,
      requestedById: actor.id,
      description: i.description.trim(),
      dueDate: due,
    },
  });
  await ev(auditId, actor.id, "evidence requested", owner.name);
  await notify([i.ownerId], `Audit evidence requested: ${a.title}`, i.description.slice(0, 200));
  return r.id;
}
export async function myEvidence(actor: Actor) {
  const rows = await prisma.b9AuditEvidenceRequest.findMany({
    where: { ownerId: actor.id },
    orderBy: { dueDate: "asc" },
    take: 100,
  });
  const audits = await prisma.b9Audit.findMany({
    where: { id: { in: rows.map((r) => r.auditId) } },
  });
  return rows.map((r) => ({
    id: r.id,
    audit: audits.find((a) => a.id === r.auditId)?.title ?? "",
    description: r.description,
    dueDate: r.dueDate.toISOString(),
    status: r.status,
    reviewNote: r.reviewNote,
    evidenceUrl: r.evidenceUrl,
    response: r.response,
    overdue: r.status === "requested" && r.dueDate.getTime() < Date.now(),
  }));
}
export async function provideEvidence(
  actor: Actor,
  id: string,
  i: { url: string; response?: string },
) {
  const r = await prisma.b9AuditEvidenceRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  if (r.ownerId !== actor.id) fail(403, "This evidence was asked of someone else.");
  if (!["requested", "rejected"].includes(r.status))
    fail(409, "This request is not waiting for evidence.");
  if (!/^https?:\/\/\S+$/i.test(i.url.trim()))
    fail(400, "Paste a link that starts with http:// or https://.");
  await prisma.b9AuditEvidenceRequest.update({
    where: { id },
    data: {
      status: "provided",
      evidenceUrl: i.url.trim(),
      response: i.response?.trim() ?? "",
      providedAt: new Date(),
    },
  });
  await ev(r.auditId, actor.id, "evidence provided");
  const a = await loadAudit(r.auditId);
  await notify([a.leadId], "Audit evidence provided", r.description.slice(0, 120));
  return { ok: true };
}
export async function reviewEvidence(actor: Actor, id: string, accept: boolean, note: string) {
  const r = await prisma.b9AuditEvidenceRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  const a = await loadAudit(r.auditId);
  lead(actor, a);
  open(a);
  if (r.status !== "provided") fail(409, "There is nothing waiting for review.");
  if (!accept && note.trim().length < 10) fail(400, "Say what is missing so the owner can fix it.");
  await prisma.b9AuditEvidenceRequest.update({
    where: { id },
    data: {
      status: accept ? "accepted" : "rejected",
      reviewNote: note.trim(),
      reviewedById: actor.id,
      reviewedAt: new Date(),
    },
  });
  await ev(r.auditId, actor.id, accept ? "evidence accepted" : "evidence rejected", note);
  await notify(
    [r.ownerId],
    accept ? "Evidence accepted" : "Evidence needs more",
    note || r.description.slice(0, 100),
  );
  return { ok: true };
}

// ---- findings
export async function addFinding(
  actor: Actor,
  auditId: string,
  i: {
    title: string;
    detail: string;
    severity: string;
    ownerId: string;
    controlId?: string | null;
  },
) {
  const a = await loadAudit(auditId);
  lead(actor, a);
  open(a);
  if (a.status === "planning") fail(409, "Findings are recorded during fieldwork or reporting.");
  if (!SEVERITIES.includes(i.severity)) fail(400, "Severity must be low, medium or high.");
  if (i.title.trim().length < 5 || i.detail.trim().length < 15)
    fail(400, "Describe the finding properly (title and at least 15 characters of detail).");
  if (i.ownerId === actor.id)
    fail(400, "The finding owner must be someone other than the lead auditor.");
  const owner = (await personMap([i.ownerId])).get(i.ownerId);
  if (!owner || NON_STAFF.includes(owner.role))
    fail(404, "Choose a member of staff to own the fix.");
  const f = await prisma.b9AuditFinding.create({
    data: {
      auditId,
      title: i.title.trim(),
      detail: i.detail.trim(),
      severity: i.severity,
      ownerId: i.ownerId,
      controlId: i.controlId ?? null,
    },
  });
  await ev(auditId, actor.id, "finding raised", i.title);
  await notify([i.ownerId], `Audit finding for you: ${f.title}`, f.detail.slice(0, 200));
  return f.id;
}
export async function myFindings(actor: Actor) {
  const rows = await prisma.b9AuditFinding.findMany({
    where: { ownerId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((f) => ({
    id: f.id,
    title: f.title,
    detail: f.detail,
    severity: f.severity,
    status: f.status,
    actionNote: f.actionNote,
    verifyNote: f.verifyNote,
  }));
}
export async function addressFinding(actor: Actor, id: string, note: string) {
  const f = await prisma.b9AuditFinding.findUnique({ where: { id } });
  if (!f) fail(404, "Finding not found.");
  if (f.ownerId !== actor.id) fail(403, "This finding is owned by someone else.");
  if (!["open", "reopened"].includes(f.status))
    fail(409, "This finding is not waiting for action.");
  if (note.trim().length < 15)
    fail(400, "Describe what you did to fix it (at least 15 characters).");
  await prisma.b9AuditFinding.update({
    where: { id },
    data: { status: "addressed", actionNote: note.trim() },
  });
  await ev(f.auditId, actor.id, "finding addressed", f.title);
  const a = await loadAudit(f.auditId);
  await notify([a.leadId], "Finding addressed", f.title);
  return { ok: true };
}
export async function verifyFinding(actor: Actor, id: string, accept: boolean, note: string) {
  const f = await prisma.b9AuditFinding.findUnique({ where: { id } });
  if (!f) fail(404, "Finding not found.");
  const a = await loadAudit(f.auditId);
  lead(actor, a);
  open(a);
  if (f.ownerId === actor.id) fail(403, "You cannot verify a fix you own.");
  if (f.status !== "addressed") fail(409, "Only an addressed finding can be verified or reopened.");
  if (!accept && note.trim().length < 10) fail(400, "Say why the fix is not enough.");
  await prisma.b9AuditFinding.update({
    where: { id },
    data: {
      status: accept ? "verified" : "reopened",
      verifyNote: note.trim(),
      verifiedById: accept ? actor.id : null,
      verifiedAt: accept ? new Date() : null,
    },
  });
  await ev(f.auditId, actor.id, accept ? "finding verified" : "finding reopened", f.title);
  await notify([f.ownerId], accept ? "Fix verified" : "Finding reopened", note || f.title);
  return { ok: true };
}

// ---- reports and closure
export async function generateReport(actor: Actor, auditId: string) {
  const a = await loadAudit(auditId);
  lead(actor, a);
  open(a);
  if (a.status === "planning") fail(409, "A report needs fieldwork first.");
  const d = await auditDetail(actor, auditId);
  const prev = await prisma.b9AuditReport.findFirst({
    where: { auditId },
    orderBy: { version: "desc" },
  });
  const version = (prev?.version ?? 0) + 1;
  const lines = [
    `AUDIT REPORT v${version}: ${a.title}`,
    `Lead auditor: ${d.lead}`,
    `Scope: ${a.scope}`,
    "",
    `EVIDENCE (${d.evidence.length})`,
    ...d.evidence.map((e) => `- ${e.description} [owner ${e.owner}] — ${e.status}`),
    "",
    `FINDINGS (${d.findings.length})`,
    ...d.findings.map(
      (f) =>
        `- [${f.severity.toUpperCase()}] ${f.title} — ${f.status}${f.actionNote ? ` | action: ${f.actionNote}` : ""}${f.verifiedBy ? ` | verified by ${f.verifiedBy}` : ""}`,
    ),
  ];
  const r = await prisma.b9AuditReport.create({
    data: { auditId, version, body: lines.join("\n"), generatedById: actor.id },
  });
  await ev(auditId, actor.id, `report v${version} generated`);
  return { id: r.id, version };
}
export async function getReport(actor: Actor, auditId: string, version: number) {
  await auditDetail(actor, auditId);
  const r = await prisma.b9AuditReport.findUnique({
    where: { auditId_version: { auditId, version } },
  });
  if (!r) fail(404, "Report version not found.");
  return { version: r.version, body: r.body, createdAt: r.createdAt.toISOString() };
}
export async function closeAudit(actor: Actor, auditId: string, note: string) {
  const a = await loadAudit(auditId);
  lead(actor, a);
  open(a);
  if (a.status !== "reporting") fail(409, "Move the audit to reporting before closing it.");
  if (note.trim().length < 10) fail(400, "Write a closing note of at least 10 characters.");
  if (!(await prisma.b9AuditReport.count({ where: { auditId } })))
    fail(409, "Generate the report before closing.");
  const unver = await prisma.b9AuditFinding.count({
    where: { auditId, status: { not: "verified" } },
  });
  if (unver) fail(409, `${unver} finding(s) are not verified yet.`);
  const out = await prisma.b9AuditEvidenceRequest.count({
    where: { auditId, status: { in: ["requested", "provided"] } },
  });
  if (out) fail(409, `${out} evidence request(s) are still outstanding.`);
  await prisma.b9Audit.update({
    where: { id: auditId },
    data: { status: "closed", closedAt: new Date(), closureNote: note.trim() },
  });
  await ev(auditId, actor.id, "closed", note);
  await log(actor, "B9_AUDIT_CLOSED", auditId);
  return { ok: true };
}
