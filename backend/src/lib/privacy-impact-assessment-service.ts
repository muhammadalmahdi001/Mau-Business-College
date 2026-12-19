// A36 SEC045 — privacy-impact assessment support. Whoever proposes a new system or use of personal data writes an assessment (purpose, data categories, risks scored likelihood × impact), submits it, and a different person — the data-protection lead, principal or ICT head — approves or rejects with a reason. A high-risk assessment can't be approved while risks lack a mitigation; special-category data raises the level.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import {
  piaDecisionProblem,
  piaProblem,
  riskLevel,
  riskProblems,
  riskScore,
  unmitigated,
  type Risk,
} from "./a36-sec-rules.js";
const DECIDERS = ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN", "AUDITOR"];
const STAFF = [
  ...DECIDERS,
  "REGISTRAR",
  "HR_OFFICER",
  "FINANCE_OFFICER",
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "LIBRARIAN",
];
export async function draft(
  actor: { id: string; role: string },
  p: {
    title: string;
    systemName: string;
    purpose: string;
    dataCategories: string[];
    specialCategory?: boolean;
    risks: Risk[];
  },
) {
  if (!STAFF.includes(actor.role)) return fail(403, "Staff only.");
  const bad = piaProblem(p) ?? riskProblems(p.risks);
  if (bad) return fail(400, bad);
  const score = riskScore(p.risks),
    special = !!p.specialCategory;
  const row = await prisma.privacyAssessment.create({
    data: {
      title: p.title.trim(),
      systemName: p.systemName.trim(),
      purpose: p.purpose.trim(),
      dataCategories: p.dataCategories,
      specialCategory: special,
      risks: p.risks as never,
      score,
      level: riskLevel(score, special),
      submittedById: actor.id,
    },
  });
  await audit(actor.id, "PIA_DRAFTED", "PrivacyAssessment", row.id, { level: row.level });
  return { ...row, unmitigated: unmitigated(p.risks).length };
}
export async function submit(actor: { id: string; role: string }, id: string) {
  const p =
    (await prisma.privacyAssessment.findUnique({ where: { id } })) ??
    fail(404, "Assessment not found.");
  if (p.submittedById !== actor.id) return fail(403, "Only the author can submit it.");
  if (p.status !== "draft") return fail(400, `This assessment is already ${p.status}.`);
  await prisma.privacyAssessment.update({ where: { id }, data: { status: "submitted" } });
  for (const r of ["PRINCIPAL", "ICT_ADMIN"])
    for (const u of await activeUsersWithRole(r, 3))
      await notify(u, "Privacy-impact assessment to review", `${p.title} (${p.level} risk).`);
  return { submitted: true };
}
export async function decide(
  actor: { id: string; role: string },
  id: string,
  approve: boolean,
  note: string,
  now = new Date(),
) {
  if (!DECIDERS.includes(actor.role)) return fail(403, "Only senior staff can decide.");
  const p =
    (await prisma.privacyAssessment.findUnique({ where: { id } })) ??
    fail(404, "Assessment not found.");
  const bad = piaDecisionProblem(
    {
      status: p.status,
      level: p.level,
      submittedById: p.submittedById,
      unmitigated: unmitigated(p.risks as unknown as Risk[]).length,
    },
    approve ? "approved" : "rejected",
    actor.id,
    note,
  );
  if (bad) return fail(400, bad);
  const row = await prisma.privacyAssessment.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decisionNote: note.trim(),
      decidedAt: now,
    },
  });
  await audit(actor.id, approve ? "PIA_APPROVED" : "PIA_REJECTED", "PrivacyAssessment", id);
  await notify(
    p.submittedById,
    `Assessment ${approve ? "approved" : "rejected"}`,
    `${p.title}: ${note.trim()}`,
  );
  return row;
}
export async function list(actor: { id: string; role: string }, status?: string) {
  const all = DECIDERS.includes(actor.role);
  return prisma.privacyAssessment.findMany({
    where: { ...(all ? {} : { submittedById: actor.id }), ...(status ? { status } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function get(actor: { id: string; role: string }, id: string) {
  const p =
    (await prisma.privacyAssessment.findUnique({ where: { id } })) ??
    fail(404, "Assessment not found.");
  if (!DECIDERS.includes(actor.role) && p.submittedById !== actor.id)
    return fail(403, "Not yours.");
  return { ...p, unmitigated: unmitigated(p.risks as unknown as Risk[]) };
}
