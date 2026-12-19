// A38 PRV019 — privacy incident logging. Any staff member can log a privacy incident (wrong recipient, over-shared list, lost paper file…); it keeps a dated timeline, can be contained and closed (closing
// needs a note once escalated), and the log shows open items oldest first. Serious ones are escalated with PRV020 (regulator clock).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { INCIDENT_FLOW, incidentProblem } from "./a38-prv-rules.js";
const STAFF = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "PRINCIPAL",
    "REGISTRAR",
    "QA_OFFICER",
    "AUDITOR",
    "TRAINER",
    "HR_OFFICER",
    "FINANCE_OFFICER",
    "LIBRARIAN",
    "EXAMINATION_OFFICER",
    "COUNSELLOR",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "ADMISSIONS_OFFICER",
  ],
  HANDLERS = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"];
type Ev = { at: string; by: string; kind: string; note: string };
export async function log(
  actor: { id: string; role: string },
  i: {
    title: string;
    severity: string;
    description: string;
    discoveredAt: Date;
    affectedCount?: number;
    dataCategories?: string[];
    containment?: string;
  },
  now = new Date(),
) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = incidentProblem(i.title, i.description, i.severity, i.discoveredAt, now);
  if (bad) return fail(400, bad);
  if ((i.affectedCount ?? 0) < 0) return fail(400, "Affected count cannot be negative.");
  const tl: Ev[] = [
    { at: now.toISOString(), by: actor.id, kind: "logged", note: "Incident logged." },
  ];
  const row = await prisma.privacyIncident.create({
    data: {
      title: i.title.trim(),
      severity: i.severity,
      description: i.description.trim(),
      discoveredAt: i.discoveredAt,
      reportedById: actor.id,
      affectedCount: i.affectedCount ?? 0,
      dataCategories: (i.dataCategories ?? []) as never,
      containment: i.containment?.trim() || null,
      timeline: tl as never,
    },
  });
  await audit(actor.id, "PRIVACY_INCIDENT_LOGGED", "PrivacyIncident", row.id, {
    severity: i.severity,
  });
  return row;
}
export async function note(
  actor: { id: string; role: string },
  id: string,
  text: string,
  now = new Date(),
) {
  if (!HANDLERS.includes(actor.role)) return fail(403, "Not allowed.");
  if (text.trim().length < 3) return fail(400, "Write the note.");
  const r = await prisma.privacyIncident.findUnique({ where: { id } });
  if (!r) return fail(404, "No such incident.");
  const tl = [
    ...(r.timeline as Ev[]),
    { at: now.toISOString(), by: actor.id, kind: "note", note: text.trim().slice(0, 1000) },
  ];
  await prisma.privacyIncident.update({ where: { id }, data: { timeline: tl as never } });
  return { id, entries: tl.length };
}
export async function move(
  actor: { id: string; role: string },
  id: string,
  to: string,
  text: string,
  now = new Date(),
) {
  if (!HANDLERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.privacyIncident.findUnique({ where: { id } });
  if (!r) return fail(404, "No such incident.");
  if (!(INCIDENT_FLOW[r.status] ?? []).includes(to))
    return fail(409, `A ${r.status} incident cannot become ${to}.`);
  if (to === "closed" && r.escalatedAt && text.trim().length < 10)
    return fail(400, "An escalated incident needs a closing note (what was done, lessons).");
  const tl = [
    ...(r.timeline as Ev[]),
    { at: now.toISOString(), by: actor.id, kind: to, note: text.trim().slice(0, 1000) },
  ];
  await prisma.privacyIncident.update({
    where: { id },
    data: {
      status: to,
      timeline: tl as never,
      closedAt: to === "closed" ? now : null,
      containment: to === "contained" && text.trim() ? text.trim() : r.containment,
    },
  });
  await audit(actor.id, "PRIVACY_INCIDENT_" + to.toUpperCase(), "PrivacyIncident", id);
  return { id, status: to };
}
export async function register(actor: { id: string; role: string }, status?: string) {
  if (!HANDLERS.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  return prisma.privacyIncident.findMany({
    where: status ? { status } : {},
    orderBy: [{ status: "asc" }, { discoveredAt: "asc" }],
    take: 300,
  });
}
export const mine = (actor: { id: string }) =>
  prisma.privacyIncident.findMany({
    where: { reportedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, title: true, severity: true, status: true, createdAt: true },
  });
