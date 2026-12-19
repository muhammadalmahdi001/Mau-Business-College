// B4 HOD-012 — programme resource requests: a department head asks, Finance endorses against department headroom, the Principal decides.
import { prisma } from "./prisma.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import { periodRange } from "./exec-budget-rules.js";
import { deptKey } from "./b4-exec-department-rules.js";
import * as R from "./b4-hod-resource-rules.js";

export const REQUESTERS = ["DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] as const;
export const ENDORSERS = ["FINANCE_OFFICER", "ACCOUNTANT"] as const;
export const DECIDERS = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const HOD_ALL = [...REQUESTERS, ...ENDORSERS, ...DECIDERS, "REGISTRAR", "AUDITOR"] as const;
const isIn = (l: readonly string[], role: string) => l.includes(role);
const deptOf = async (actor: Actor) =>
  (
    await prisma.staffProfile.findUnique({
      where: { userId: actor.id },
      select: { department: true },
    })
  )?.department?.trim() || null;

export async function options(actor: Actor) {
  if (!isIn(HOD_ALL, actor.role)) fail(403, "Not available for your role.");
  const [programmes, department] = await Promise.all([
    prisma.programme.findMany({
      where: { approvalStatus: { not: "withdrawn" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 300,
    }),
    deptOf(actor),
  ]);
  return {
    programmes,
    department,
    kinds: R.KINDS,
    priorities: R.PRIORITIES,
    principalOnlyAbove: R.PRINCIPAL_ONLY_ABOVE,
    canRequest: isIn(REQUESTERS, actor.role) && !!department,
  };
}
export async function headroomFor(department: string, neededBy: Date) {
  const period = R.periodOf(neededBy);
  const range = periodRange(period);
  const [budgets, expenses] = await Promise.all([
    prisma.budget.findMany({
      where: { fiscalPeriod: period, status: "approved" },
      select: { department: true, allocatedAmount: true },
    }),
    range
      ? prisma.expense.findMany({
          where: { incurredAt: { gte: range.from, lt: range.to }, department: { not: null } },
          select: { department: true, amount: true },
        })
      : Promise.resolve([]),
  ]);
  const k = deptKey(department);
  const budget = budgets
    .filter((b) => deptKey(b.department) === k)
    .reduce((a, b) => a + Number(b.allocatedAmount), 0);
  const spent = expenses
    .filter((e) => deptKey(e.department ?? "") === k)
    .reduce((a, e) => a + Number(e.amount), 0);
  return {
    period,
    budget: Math.round(budget),
    spent: Math.round(spent),
    headroom: R.headroom(budget, spent),
  };
}
const shape = (r: any, who: Map<string, any>, prog: Map<string, string>) => ({
  id: r.id,
  code: r.code,
  programmeId: r.programmeId,
  programme: prog.get(r.programmeId) ?? "Unknown programme",
  department: r.department,
  kind: r.kind,
  title: r.title,
  justification: r.justification,
  items: r.items as R.Item[],
  totalKes: r.totalKes,
  priority: r.priority,
  studentsAffected: r.studentsAffected,
  neededBy: r.neededBy,
  status: r.status,
  requestedBy: nameOf(who, r.requestedById),
  endorsedBy: nameOf(who, r.endorsedById),
  endorseNote: r.endorseNote,
  headroomKes: r.headroomKes,
  decidedBy: nameOf(who, r.decidedById),
  decisionNote: r.decisionNote,
  approvedKes: r.approvedKes,
  createdAt: r.createdAt,
});
export async function list(actor: Actor, scope: string) {
  if (!isIn(HOD_ALL, actor.role)) fail(403, "Not available for your role.");
  const dept = await deptOf(actor);
  let where: Record<string, unknown> = {};
  if (scope === "mine") where = { requestedById: actor.id };
  else if (scope === "queue")
    where = {
      status: isIn(ENDORSERS, actor.role)
        ? "submitted"
        : isIn(DECIDERS, actor.role)
          ? "endorsed"
          : "__none__",
    };
  else if (isIn(REQUESTERS, actor.role))
    where = dept ? { department: dept } : { requestedById: actor.id };
  const rows = await prisma.hodResourceRequest.findMany({
    where: where as never,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const [who, progs] = await Promise.all([
    people(rows.flatMap((r) => [r.requestedById, r.endorsedById, r.decidedById])),
    prisma.programme.findMany({
      where: { id: { in: rows.map((r) => r.programmeId) } },
      select: { id: true, name: true },
    }),
  ]);
  const prog = new Map(progs.map((p) => [p.id, p.name]));
  let items = rows.map((r) => shape(r, who, prog));
  if (scope === "queue")
    items = R.queueOrder(items.map((i) => ({ ...i, neededBy: new Date(i.neededBy) }))) as never;
  return {
    items,
    tally: {
      open: items.filter((i) => ["submitted", "endorsed"].includes(i.status)).length,
      approvedKes: items
        .filter((i) => ["approved", "partly_approved", "fulfilled"].includes(i.status))
        .reduce((a, i) => a + (i.approvedKes ?? 0), 0),
    },
  };
}
export async function detail(actor: Actor, id: string) {
  if (!isIn(HOD_ALL, actor.role)) fail(403, "Not available for your role.");
  const r = await prisma.hodResourceRequest.findUnique({
    where: { id },
    include: { events: { orderBy: { at: "asc" } } },
  });
  if (!r) fail(404, "That request does not exist.");
  if (isIn(REQUESTERS, actor.role)) {
    const d = await deptOf(actor);
    if (r.requestedById !== actor.id && r.department !== d)
      fail(403, "That request belongs to another department.");
  }
  const [who, prog] = await Promise.all([
    people([r.requestedById, r.endorsedById, r.decidedById, ...r.events.map((e) => e.actorId)]),
    prisma.programme.findUnique({ where: { id: r.programmeId }, select: { name: true } }),
  ]);
  const head = await headroomFor(r.department, r.neededBy);
  const deciderCheck = R.mayDecide(
    isIn(DECIDERS, actor.role) ? actor.role : "PRINCIPAL",
    r.totalKes,
  );
  return {
    ...shape(r, who, new Map([[r.programmeId, prog?.name ?? "Unknown programme"]])),
    headroom: head,
    overBudget: r.totalKes > head.headroom && head.budget > 0,
    noBudget: head.budget === 0,
    events: r.events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: nameOf(who, e.actorId, "System"),
      at: e.at,
    })),
    principalOnly: !!deciderCheck && r.totalKes > R.PRINCIPAL_ONLY_ABOVE,
  };
}
export type CreateBody = {
  programmeId: string;
  kind: string;
  title: string;
  justification: string;
  items: R.Item[];
  priority: string;
  studentsAffected: number;
  neededBy: string;
  submit: boolean;
};
export async function create(actor: Actor, b: CreateBody) {
  if (!isIn(REQUESTERS, actor.role))
    fail(403, "Only department heads and programme coordinators can request resources.");
  const department = await deptOf(actor);
  if (!department)
    fail(
      400,
      "Your staff profile has no department, so the request cannot be placed. Ask HR to set it.",
    );
  const prog = await prisma.programme.findUnique({
    where: { id: b.programmeId },
    select: { id: true },
  });
  if (!prog) fail(400, "Choose a programme from the list.");
  const neededBy = new Date(b.neededBy);
  const bad = R.requestProblem(
    {
      kind: b.kind,
      title: b.title,
      justification: b.justification,
      items: b.items,
      priority: b.priority,
      studentsAffected: b.studentsAffected,
      neededBy,
    },
    new Date(),
  );
  if (bad) fail(400, bad);
  const year = new Date().getUTCFullYear();
  const n = await prisma.hodResourceRequest.count({
    where: { code: { startsWith: `PR-${year}-` } },
  });
  const row = await prisma.hodResourceRequest.create({
    data: {
      code: R.codeFor(year, n + 1),
      programmeId: b.programmeId,
      department,
      kind: b.kind,
      title: b.title.trim(),
      justification: b.justification.trim(),
      items: b.items as never,
      totalKes: R.total(b.items),
      priority: b.priority,
      studentsAffected: b.studentsAffected,
      neededBy,
      status: b.submit ? "submitted" : "draft",
      requestedById: actor.id,
      events: { create: { action: b.submit ? "submitted" : "drafted", actorId: actor.id } },
    },
  });
  await audit(actor, "HOD_RESOURCE_REQUESTED", "HodResourceRequest", row.id, {
    code: row.code,
    totalKes: row.totalKes,
  });
  if (b.submit)
    await notifyRole(
      ["FINANCE_OFFICER", "ACCOUNTANT"],
      `Resource request ${row.code} needs endorsement`,
      `${department}: ${row.title}, KES ${row.totalKes.toLocaleString("en-KE")}`,
    );
  return { id: row.id, code: row.code, status: row.status };
}
async function notifyRole(roles: string[], title: string, body: string) {
  const u = await prisma.user.findMany({
    where: { role: { in: roles as never[] }, isActive: true },
    select: { id: true },
  });
  await notify(
    u.map((x) => x.id),
    title,
    body,
  );
}
async function load(id: string) {
  const r = await prisma.hodResourceRequest.findUnique({ where: { id } });
  if (!r) fail(404, "That request does not exist.");
  return r;
}
async function move(
  actor: Actor,
  id: string,
  to: string,
  action: string,
  extra: Record<string, unknown>,
  note?: string,
) {
  const r = await load(id);
  if (!R.canMove(r.status, to))
    fail(409, `A ${r.status.replace("_", " ")} request cannot become ${to.replace("_", " ")}.`);
  await prisma.hodResourceRequest.update({
    where: { id },
    data: {
      status: to,
      ...extra,
      events: { create: { action, note: note ?? null, actorId: actor.id } },
    },
  });
  await audit(actor, `HOD_RESOURCE_${action.toUpperCase()}`, "HodResourceRequest", id, {
    code: r.code,
  });
  return r;
}
export async function submit(actor: Actor, id: string) {
  const r = await load(id);
  if (r.requestedById !== actor.id)
    fail(403, "Only the person who wrote the request can submit it.");
  await move(actor, id, "submitted", "submitted", {});
  await notifyRole(
    ["FINANCE_OFFICER", "ACCOUNTANT"],
    `Resource request ${r.code} needs endorsement`,
    `${r.department}: ${r.title}`,
  );
  return { ok: true };
}
export async function withdraw(actor: Actor, id: string, note: string) {
  const r = await load(id);
  if (r.requestedById !== actor.id)
    fail(403, "Only the person who made the request can withdraw it.");
  if (note.trim().length < 5) fail(400, "Say why you are withdrawing it.");
  await move(actor, id, "withdrawn", "withdrawn", {}, note.trim());
  return { ok: true };
}
export async function endorse(actor: Actor, id: string, ok: boolean, note: string) {
  if (!isIn(ENDORSERS, actor.role)) fail(403, "Only Finance can endorse a resource request.");
  const r = await load(id);
  if (r.requestedById === actor.id)
    fail(403, "You made this request, so someone else must endorse it.");
  if (note.trim().length < 10) fail(400, "Give a note of at least 10 characters.");
  const head = await headroomFor(r.department, r.neededBy);
  await move(
    actor,
    id,
    ok ? "endorsed" : "rejected",
    ok ? "endorsed" : "rejected_by_finance",
    ok
      ? {
          endorsedById: actor.id,
          endorseNote: note.trim(),
          endorsedAt: new Date(),
          headroomKes: head.headroom,
        }
      : { decidedById: actor.id, decidedAt: new Date(), decisionNote: note.trim() },
    note.trim(),
  );
  if (ok)
    await notifyRole(
      ["PRINCIPAL", "DEPUTY_PRINCIPAL"],
      `Resource request ${r.code} awaits your decision`,
      `${r.department}: KES ${r.totalKes.toLocaleString("en-KE")}`,
    );
  await notify(
    [r.requestedById],
    `Resource request ${r.code} ${ok ? "endorsed by Finance" : "rejected by Finance"}`,
    note.trim(),
  );
  return { ok: true, headroom: head };
}
export async function decide(
  actor: Actor,
  id: string,
  outcome: "approved" | "partly_approved" | "rejected",
  approvedKes: number | null | undefined,
  note: string,
) {
  const r = await load(id);
  const no = R.mayDecide(actor.role, r.totalKes);
  if (no) fail(403, no);
  if (r.requestedById === actor.id)
    fail(403, "You made this request, so someone else must decide it.");
  const bad = R.approvalProblem(r.totalKes, approvedKes, outcome, note);
  if (bad) fail(400, bad);
  const amount =
    outcome === "approved"
      ? r.totalKes
      : outcome === "partly_approved"
        ? (approvedKes as number)
        : null;
  await move(
    actor,
    id,
    outcome,
    outcome,
    {
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note.trim(),
      approvedKes: amount,
    },
    note.trim(),
  );
  await notify(
    [r.requestedById],
    `Resource request ${r.code}: ${outcome.replace("_", " ")}`,
    note.trim(),
  );
  return { ok: true, approvedKes: amount };
}
export async function fulfil(actor: Actor, id: string, note: string) {
  const r = await load(id);
  if (r.requestedById !== actor.id && !isIn(ENDORSERS, actor.role))
    fail(403, "Only the requester or Finance can mark this as received.");
  if (note.trim().length < 5) fail(400, "Say what was received.");
  await move(actor, id, "fulfilled", "fulfilled", { fulfilledAt: new Date() }, note.trim());
  return { ok: true };
}
