// B7 CNL-006/008 caseload: counts only, never reasons. Shows counsellors and the head of counselling how work is spread.
import { prisma } from "./prisma.js";
import { fail, nameOf, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-cld-rules.js";

export const READ = ["COUNSELLOR"] as const;

export async function caseload(actor: Actor) {
  may(READ, actor, "Caseload figures are restricted to counselling staff.");
  const now = new Date();
  const reqs = await prisma.counsellingRequest.findMany({
    select: { id: true, status: true, createdAt: true, handledById: true, closedAt: true },
    orderBy: { createdAt: "desc" },
    take: 1500,
  });
  const attempts = await prisma.b7ContactAttempt.findMany({
    where: { requestId: { in: reqs.map((r) => r.id) } },
    select: { requestId: true, attemptedAt: true },
  });
  const plans = await prisma.b7SupportPlan.findMany({
    where: { status: { in: ["draft", "active"] } },
    select: { counsellorId: true, status: true, reviewOn: true },
  });
  const counsellors = await prisma.user.findMany({
    where: { role: "COUNSELLOR", isActive: true },
    select: { id: true },
  });
  const open = reqs.filter(R.isOpen);
  const loads: R.Load[] = counsellors.map((c) => ({
    counsellorId: c.id,
    openCases: open.filter((r) => r.handledById === c.id).length,
    activePlans: plans.filter((p) => p.counsellorId === c.id && p.status === "active").length,
    plansDue: plans.filter((p) => p.counsellorId === c.id && p.reviewOn < now).length,
  }));
  const who = await people(counsellors.map((c) => c.id));
  const contact = open.map((r) => ({ r, c: R.firstContact(r, attempts, now) }));
  const done = reqs
    .filter((r) => attempts.some((a) => a.requestId === r.id))
    .map((r) => R.firstContact(r, attempts, now).days);
  return {
    summary: {
      open: open.length,
      unassigned: open.filter((r) => !r.handledById).length,
      aged: open.filter((r) => R.ageBand(r, now) === "aged").length,
      waitingFirstContact: contact.filter((x) => !x.c.reached).length,
      lateFirstContact: contact.filter((x) => x.c.late).length,
      medianDaysToFirstContact: R.median(done),
      firstContactDays: R.FIRST_CONTACT_DAYS,
    },
    suggestedNext: R.nextFree(loads) ? nameOf(who, R.nextFree(loads)) : null,
    counsellors: loads.map((l) => ({
      ...l,
      name: nameOf(who, l.counsellorId),
      mine: l.counsellorId === actor.id,
      flag: R.flag(l, loads),
    })),
    ageing: ["new", "waiting", "aged"].map((b) => ({
      band: b,
      count: open.filter((r) => R.ageBand(r, now) === b).length,
    })),
  };
}
/** Take an unassigned open case: sets handler to the caller. Only unassigned cases may be claimed. */
export async function claim(actor: Actor, requestId: string) {
  may(READ, actor, "Only counsellors take cases.");
  const r = await prisma.counsellingRequest.findUnique({
    where: { id: requestId },
    select: { id: true, handledById: true, closedAt: true, status: true },
  });
  if (!r) fail(404, "Case not found.");
  if (r.closedAt || (r.status !== "requested" && r.status !== "scheduled"))
    fail(409, "This case is already closed.");
  if (r.handledById && r.handledById !== actor.id)
    fail(409, "Another counsellor already has this case.");
  await prisma.counsellingRequest.update({ where: { id: r.id }, data: { handledById: actor.id } });
  return { ok: true };
}
export async function unassigned(actor: Actor) {
  may(READ, actor, "Only counsellors see waiting cases.");
  const now = new Date();
  const rows = await prisma.counsellingRequest.findMany({
    where: { handledById: null, closedAt: null, status: { in: ["requested", "scheduled"] } },
    select: {
      id: true,
      status: true,
      createdAt: true,
      handledById: true,
      closedAt: true,
      student: { select: { fullName: true, studentNumber: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return {
    items: rows.map((r) => ({
      id: r.id,
      student: `${r.student.fullName} (${r.student.studentNumber})`,
      waitingSince: r.createdAt,
      band: R.ageBand(r, now),
    })),
  };
}
