// B9 — regulator inspection desk: time-boxed scopes (RIN-003/015), evidence index (RIN-004), approved policies (RIN-005), access log (RIN-013).
import { prisma } from "./prisma.js";
import { audit as log, fail, notify, personMap, type Actor } from "./b9-common.js";

export const AREAS = [
  { id: "policies", label: "Approved policies and procedures", personal: false },
  { id: "quality", label: "Quality assurance records", personal: false },
  { id: "facilities", label: "Facilities and safety records", personal: false },
  { id: "staffing", label: "Staffing levels and qualifications summary", personal: false },
  { id: "governance", label: "Governance and board minutes (public class)", personal: false },
  { id: "assessment_process", label: "Assessment process evidence (totals only)", personal: false },
  { id: "student_records", label: "Individual student records", personal: true },
  { id: "staff_files", label: "Individual staff files", personal: true },
  { id: "payments", label: "Fee payments by person", personal: true },
];
const MANAGERS = ["REGISTRAR", "QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
const MAX_DAYS = 30;
const areaById = (id: string) => AREAS.find((a) => a.id === id);

async function logAccess(scopeId: string | null, userId: string, action: string, target = "") {
  await prisma.b9InspectionAccess.create({ data: { scopeId, userId, action, target } });
}

export async function grantScope(
  actor: Actor,
  i: {
    inspectorId: string;
    title: string;
    purpose: string;
    areas: string[];
    startsOn: string;
    endsOn: string;
  },
) {
  if (!MANAGERS.includes(actor.role))
    fail(403, "Only the registrar, QA, or management can open access for an inspector.");
  const ins = (await personMap([i.inspectorId])).get(i.inspectorId);
  if (!ins || ins.role !== "REGULATORY_INSPECTOR") fail(404, "Choose a regulatory inspector.");
  if (i.title.trim().length < 5 || i.purpose.trim().length < 10)
    fail(400, "Give the inspection a title and state its purpose.");
  if (!i.areas?.length) fail(400, "Choose at least one area.");
  for (const a of i.areas) {
    const d = areaById(a);
    if (!d) fail(400, `Unknown area "${a}".`);
    if (d.personal)
      fail(
        400,
        `"${d.label}" contains personal data and cannot be opened to an inspector through this desk. Use a data-protection-approved disclosure instead.`,
      );
  }
  const s = new Date(i.startsOn),
    e = new Date(i.endsOn);
  if ([s, e].some((d) => Number.isNaN(d.getTime()))) fail(400, "Both dates are required.");
  if (e.getTime() < s.getTime()) fail(400, "The end date is before the start date.");
  if ((e.getTime() - s.getTime()) / 86_400_000 > MAX_DAYS)
    fail(
      400,
      `Access can last at most ${MAX_DAYS} days. Grant a new scope if more time is needed.`,
    );
  const row = await prisma.b9InspectionScope.create({
    data: {
      inspectorId: i.inspectorId,
      title: i.title.trim(),
      purpose: i.purpose.trim(),
      areas: i.areas as never,
      startsOn: s,
      endsOn: e,
      createdById: actor.id,
    },
  });
  await notify(
    [i.inspectorId],
    `Inspection access granted: ${row.title}`,
    `From ${i.startsOn} to ${i.endsOn}`,
  );
  await log(actor, "B9_INSPECTION_SCOPE", row.id, { inspector: i.inspectorId });
  return row.id;
}

export async function revokeScope(actor: Actor, id: string) {
  if (!MANAGERS.includes(actor.role)) fail(403, "Not allowed.");
  const s = await prisma.b9InspectionScope.findUnique({ where: { id } });
  if (!s) fail(404, "Scope not found.");
  if (s.status === "revoked") fail(409, "Already revoked.");
  await prisma.b9InspectionScope.update({
    where: { id },
    data: { status: "revoked", revokedAt: new Date() },
  });
  await notify([s.inspectorId], "Inspection access withdrawn", s.title);
  await log(actor, "B9_INSPECTION_REVOKED", id);
  return { ok: true };
}

const live = (s: { status: string; startsOn: Date; endsOn: Date }) =>
  s.status === "active" &&
  s.startsOn.getTime() <= Date.now() + 86_400_000 - 1 &&
  s.endsOn.getTime() + 86_400_000 > Date.now();
const state = (s: { status: string; startsOn: Date; endsOn: Date }) =>
  s.status === "revoked"
    ? "revoked"
    : s.endsOn.getTime() + 86_400_000 <= Date.now()
      ? "expired"
      : s.startsOn.getTime() > Date.now()
        ? "not started"
        : "active";

export async function listScopes(actor: Actor) {
  const isInspector = actor.role === "REGULATORY_INSPECTOR";
  if (!isInspector && !MANAGERS.includes(actor.role)) fail(403, "Not available to your role.");
  const rows = await prisma.b9InspectionScope.findMany({
    where: isInspector ? { inspectorId: actor.id } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const names = await personMap(rows.map((r) => r.inspectorId));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    purpose: r.purpose,
    inspector: names.get(r.inspectorId)?.name ?? "Unknown user",
    areas: (r.areas as string[]).map((a) => areaById(a)?.label ?? a),
    areaIds: r.areas as string[],
    startsOn: r.startsOn.toISOString(),
    endsOn: r.endsOn.toISOString(),
    state: state(r),
  }));
}

async function activeScope(actor: Actor, scopeId: string) {
  const s = await prisma.b9InspectionScope.findUnique({ where: { id: scopeId } });
  if (!s || s.inspectorId !== actor.id) {
    await logAccess(null, actor.id, "refused", `unknown scope ${scopeId}`);
    fail(403, "You have no access scope with that reference.");
  }
  if (!live(s)) {
    await logAccess(s.id, actor.id, "refused", `scope ${state(s)}`);
    fail(403, `Your access for "${s.title}" is ${state(s)}.`);
  }
  return s;
}

export async function addEvidence(
  actor: Actor,
  scopeId: string,
  i: { title: string; area: string; url: string; description?: string },
) {
  if (!MANAGERS.includes(actor.role))
    fail(403, "Only the registrar, QA, or management can add to the evidence index.");
  const s = await prisma.b9InspectionScope.findUnique({ where: { id: scopeId } });
  if (!s) fail(404, "Scope not found.");
  const d = areaById(i.area);
  if (!d || d.personal) fail(400, "Choose a non-personal area.");
  if (!(s.areas as string[]).includes(i.area))
    fail(400, "That area is not part of this inspection's scope.");
  if (i.title.trim().length < 3) fail(400, "Give the document a title.");
  if (!/^https?:\/\/\S+$/i.test(i.url.trim()))
    fail(400, "The document link must start with http:// or https://.");
  const e = await prisma.b9InspectionEvidence.create({
    data: {
      scopeId,
      title: i.title.trim(),
      area: i.area,
      url: i.url.trim(),
      description: i.description ?? "",
      addedById: actor.id,
    },
  });
  return e.id;
}

export async function evidenceIndex(actor: Actor, scopeId: string) {
  if (actor.role === "REGULATORY_INSPECTOR") {
    const s = await activeScope(actor, scopeId);
    const rows = await prisma.b9InspectionEvidence.findMany({
      where: { scopeId, area: { in: s.areas as string[] } },
      orderBy: { createdAt: "asc" },
    });
    await logAccess(scopeId, actor.id, "viewed_index", `${rows.length} items`);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      area: areaById(r.area)?.label ?? r.area,
      description: r.description,
    }));
  }
  if (!MANAGERS.includes(actor.role)) fail(403, "Not available to your role.");
  const rows = await prisma.b9InspectionEvidence.findMany({
    where: { scopeId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    area: areaById(r.area)?.label ?? r.area,
    description: r.description,
    url: r.url,
  }));
}

export async function openEvidence(actor: Actor, scopeId: string, evidenceId: string) {
  const s = await activeScope(actor, scopeId);
  const e = await prisma.b9InspectionEvidence.findUnique({ where: { id: evidenceId } });
  if (!e || e.scopeId !== scopeId || !(s.areas as string[]).includes(e.area)) {
    await logAccess(scopeId, actor.id, "refused", `evidence ${evidenceId}`);
    fail(403, "That document is outside your scope.");
  }
  await logAccess(scopeId, actor.id, "opened_evidence", e.title);
  return { title: e.title, url: e.url };
}

/** Approved, published policies — the only policy documents an inspector may open. */
export async function approvedPolicies(actor: Actor, scopeId: string) {
  const s = await activeScope(actor, scopeId);
  if (!(s.areas as string[]).includes("policies")) {
    await logAccess(scopeId, actor.id, "refused", "policies not in scope");
    fail(403, "Policies are not part of your inspection scope.");
  }
  const rows = await prisma.wfPolicy.findMany({
    where: { status: "published" },
    orderBy: { title: "asc" },
    select: {
      id: true,
      title: true,
      category: true,
      version: true,
      publishedAt: true,
      summary: true,
    },
  });
  await logAccess(scopeId, actor.id, "viewed_index", `${rows.length} policies`);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    version: r.version,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    summary: r.summary,
  }));
}
export async function openPolicy(actor: Actor, scopeId: string, policyId: string) {
  const s = await activeScope(actor, scopeId);
  const p = await prisma.wfPolicy.findUnique({ where: { id: policyId } });
  if (!(s.areas as string[]).includes("policies") || !p || p.status !== "published") {
    await logAccess(scopeId, actor.id, "refused", `policy ${policyId}`);
    fail(403, "Only approved, published policies can be opened.");
  }
  await logAccess(scopeId, actor.id, "opened_document", `${p.title} v${p.version}`);
  return { title: p.title, version: p.version, url: p.documentUrl };
}

export async function accessLog(actor: Actor, scopeId: string) {
  if (!MANAGERS.includes(actor.role))
    fail(403, "Only the registrar, QA, or management can read the access log.");
  const rows = await prisma.b9InspectionAccess.findMany({
    where: { scopeId },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const names = await personMap(rows.map((r) => r.userId));
  return rows.map((r) => ({
    id: r.id,
    who: names.get(r.userId)?.name ?? "Unknown user",
    action: r.action,
    target: r.target,
    at: r.createdAt.toISOString(),
  }));
}
export async function refusedLog(actor: Actor) {
  if (!MANAGERS.includes(actor.role)) fail(403, "Not allowed.");
  const rows = await prisma.b9InspectionAccess.findMany({
    where: { action: "refused" },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const names = await personMap(rows.map((r) => r.userId));
  return rows.map((r) => ({
    id: r.id,
    who: names.get(r.userId)?.name ?? "Unknown user",
    target: r.target,
    at: r.createdAt.toISOString(),
  }));
}
export function areaCatalogue() {
  return AREAS.map((a) => ({ id: a.id, label: a.label, personal: a.personal }));
}
