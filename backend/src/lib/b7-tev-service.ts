// B7 TVC-030 TVETS 05:2023 clause mapping: each clause gets an honest status, an owner, a basis and a review date tied to the evidence register.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-tev-rules.js";

export const READ = [
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
  "AUDITOR",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "REGULATORY_INSPECTOR",
  "BOARD_MEMBER",
] as const;
export const WORK = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;

export async function ensureSeed(standard = R.STANDARD) {
  if (standard !== R.STANDARD) return;
  if ((await prisma.b7StandardClause.count({ where: { standard } })) >= R.CLAUSES.length) return;
  await prisma.b7StandardClause.createMany({
    data: R.CLAUSES.map((c) => ({
      standard,
      clause: c.clause,
      title: c.title,
      parent: c.parent,
      sortKey: R.sortKey(c.clause),
    })),
    skipDuplicates: true,
  });
}
export async function standards(actor: Actor) {
  may(READ, actor, "Standards mapping is for quality and senior staff.");
  await ensureSeed();
  const rows = await prisma.b7StandardClause.groupBy({ by: ["standard"], _count: { _all: true } });
  return { items: rows.map((r) => ({ standard: r.standard, clauses: r._count._all })) };
}
export async function board(actor: Actor, standard: string) {
  may(READ, actor, "Standards mapping is for quality and senior staff.");
  await ensureSeed(standard);
  const now = new Date();
  const clauses = await prisma.b7StandardClause.findMany({
    where: { standard },
    orderBy: { sortKey: "asc" },
  });
  const maps = await prisma.b7ClauseMapping.findMany({
    where: { clauseId: { in: clauses.map((c) => c.id) } },
  });
  const who = await people(maps.flatMap((m) => [m.ownerId, m.assessedById]));
  const ev = await prisma.b7EvidenceRecord.findMany({
    where: { id: { in: maps.map((m) => m.evidenceId).filter((x): x is string => !!x) } },
    select: { id: true, code: true, title: true, approvalStatus: true },
  });
  const items = clauses.map((c) => {
    const m = maps.find((x) => x.clauseId === c.id) ?? null;
    const e = m?.evidenceId ? ev.find((x) => x.id === m.evidenceId) : null;
    return {
      id: c.id,
      clause: c.clause,
      title: c.title,
      parent: c.parent,
      health: R.health(m, now),
      status: m?.status ?? null,
      basisType: m?.basisType ?? null,
      basisRef: m?.basisRef ?? null,
      evidence: e
        ? { id: e.id, code: e.code, title: e.title, approved: e.approvalStatus === "approved" }
        : null,
      owner: m ? nameOf(who, m.ownerId) : null,
      ownerId: m?.ownerId ?? null,
      assessedAt: m?.assessedAt ?? null,
      nextReviewAt: m?.nextReviewAt ?? null,
      note: m?.note ?? null,
    };
  });
  return {
    standard,
    statuses: R.STATUSES,
    basis: R.BASIS,
    canWork: (WORK as readonly string[]).includes(actor.role),
    items,
    summary: R.summarise(items.map((i) => i.health)),
  };
}
export async function evidenceChoices(actor: Actor, standard: string) {
  may(READ, actor, "Standards mapping is for quality and senior staff.");
  const rows = await prisma.b7EvidenceRecord.findMany({
    where: { approvalStatus: "approved", standardRefs: { has: standard } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, code: true, title: true, classification: true },
  });
  return {
    items: rows
      .filter(
        (r) =>
          ["public", "internal"].includes(r.classification) ||
          (WORK as readonly string[]).includes(actor.role),
      )
      .map((r) => ({ id: r.id, label: `${r.code}: ${r.title}` })),
  };
}
export async function owners(actor: Actor) {
  may(READ, actor, "Standards mapping is for quality and senior staff.");
  const u = await prisma.user.findMany({
    where: { isActive: true, role: { in: [...READ] as never[] } },
    select: { id: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
export async function assess(
  actor: Actor,
  clauseId: string,
  i: {
    status: string;
    basisType: string;
    basisRef: string;
    evidenceId: string | null;
    ownerId: string;
    nextReviewAt: Date;
    note: string;
  },
) {
  may(WORK, actor, "Only quality or senior staff record a clause assessment.");
  const c = await prisma.b7StandardClause.findUnique({ where: { id: clauseId } });
  if (!c) fail(404, "Clause not found.");
  let approved: boolean | null = null;
  if (i.basisType === "evidence" || i.evidenceId) {
    if (!i.evidenceId) fail(400, "Choose the evidence item.");
    const e = await prisma.b7EvidenceRecord.findUnique({ where: { id: i.evidenceId } });
    if (!e) fail(404, "Evidence not found.");
    if (!e.standardRefs.includes(c.standard))
      fail(400, `That evidence is not tied to ${c.standard}.`);
    approved = e.approvalStatus === "approved";
  }
  const bad = R.assessProblem({ ...i, evidenceApproved: approved, now: new Date() });
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "Choose an owner from the list.");
  const data = {
    status: i.status,
    basisType: i.basisType,
    basisRef: i.basisRef.trim(),
    evidenceId: i.evidenceId,
    ownerId: i.ownerId,
    assessedById: actor.id,
    assessedAt: new Date(),
    nextReviewAt: i.nextReviewAt,
    note: i.note.trim(),
  };
  await prisma.b7ClauseMapping.upsert({
    where: { clauseId },
    create: { clauseId, ...data },
    update: data,
  });
  await prisma.b7ClauseMappingLog.create({
    data: { clauseId, status: i.status, note: i.note.trim(), byId: actor.id },
  });
  await audit(actor, "TEV_ASSESS", "B7StandardClause", clauseId, { status: i.status });
  return { saved: true };
}
export async function history(actor: Actor, clauseId: string) {
  may(READ, actor, "Standards mapping is for quality and senior staff.");
  const rows = await prisma.b7ClauseMappingLog.findMany({
    where: { clauseId },
    orderBy: { at: "desc" },
    take: 30,
  });
  const who = await people(rows.map((r) => r.byId));
  return {
    items: rows.map((r) => ({ at: r.at, status: r.status, note: r.note, by: nameOf(who, r.byId) })),
  };
}
export async function importClauses(actor: Actor, standard: string, csv: string) {
  may(WORK, actor, "Only quality or senior staff add clauses.");
  if (standard.trim().length < 4) fail(400, "Name the standard.");
  const p = R.parseClauseCsv(csv);
  if (p.errors.length) fail(400, p.errors.slice(0, 3).join(" "));
  if (!p.rows.length) fail(400, "No clauses found in that file.");
  if (p.rows.length > 400) fail(400, "Import at most 400 clauses at a time.");
  const res = await prisma.b7StandardClause.createMany({
    data: p.rows.map((r) => ({
      standard: standard.trim(),
      clause: r.clause,
      title: r.title.slice(0, 300),
      parent: r.clause.includes(".") ? r.clause.split(".").slice(0, -1).join(".") : null,
      sortKey: R.sortKey(r.clause),
    })),
    skipDuplicates: true,
  });
  await audit(actor, "TEV_IMPORT", "B7StandardClause", standard, { added: res.count });
  return { added: res.count, skipped: p.rows.length - res.count };
}
