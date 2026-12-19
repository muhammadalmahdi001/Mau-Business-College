// B5 STD-017 — scholarship applications: staff open an opportunity, students apply from their portal, the committee shortlists and awards.
// Awarding writes the existing Scholarship row, so the fee statement picks it up.
import { prisma } from "./prisma.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import * as R from "./b5-std-rules.js";

export const MANAGERS = [
  "FINANCE_OFFICER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const READERS = [...MANAGERS, "AUDITOR"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const manage = (a: Actor) => {
  if (!isIn(MANAGERS, a.role)) fail(403, "Your role cannot manage scholarship opportunities.");
};
const studentOf = async (a: Actor) => {
  const s = await prisma.student.findUnique({
    where: { userId: a.id },
    select: { id: true, fullName: true, programmeId: true, academicStatus: true },
  });
  if (!s) fail(403, "Only students can apply.");
  return s;
};
const progIds = (j: unknown): string[] =>
  Array.isArray(j) ? j.filter((x): x is string => typeof x === "string") : [];

const shapeCall = (
  c: any,
  applied: number,
  awarded: number,
  mine?: { status: string; code: string } | null,
) => ({
  id: c.id,
  code: c.code,
  title: c.title,
  sponsorName: c.sponsorName,
  kind: c.kind,
  amountKes: c.amountKes,
  places: c.places,
  semester: c.semester,
  criteria: c.criteria,
  needBased: c.needBased,
  eligibleProgrammeIds: progIds(c.eligibleProgrammeIds),
  opensAt: c.opensAt,
  closesAt: c.closesAt,
  status: c.status,
  applications: applied,
  awarded,
  placesLeft: Math.max(0, c.places - awarded),
  mine: mine ?? null,
});

export async function options(actor: Actor) {
  if (!isIn([...READERS, "STUDENT"], actor.role)) fail(403, "Not available for your role.");
  const programmes = await prisma.programme.findMany({
    where: { approvalStatus: { not: "withdrawn" } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 300,
  });
  return {
    programmes,
    kinds: R.KINDS,
    canManage: isIn(MANAGERS, actor.role),
    principalOnlyAbove: R.PRINCIPAL_ONLY_ABOVE,
    minStatement: R.MIN_STATEMENT,
  };
}
/** Staff: every call with counts. Student: calls with an eligibility verdict for them. */
export async function listCalls(actor: Actor) {
  const calls = await prisma.scholarshipCall.findMany({ orderBy: { closesAt: "desc" }, take: 200 });
  const apps = await prisma.scholarshipApplication.groupBy({
    by: ["callId", "status"],
    _count: { _all: true },
    where: { callId: { in: calls.map((c) => c.id) } },
  });
  const count = (id: string, st?: string) =>
    apps
      .filter((a) => a.callId === id && (!st || a.status === st))
      .reduce((n, a) => n + a._count._all, 0);
  const now = new Date();
  if (actor.role === "STUDENT") {
    const s = await studentOf(actor);
    const mine = await prisma.scholarshipApplication.findMany({
      where: { studentId: s.id },
      select: { callId: true, status: true, code: true },
    });
    const m = new Map(mine.map((x) => [x.callId, x]));
    return {
      items: calls
        .filter((c) => c.status === "open" || m.has(c.id))
        .map((c) => ({
          ...shapeCall(c, count(c.id), count(c.id, "awarded"), m.get(c.id)),
          eligibility: R.eligibility(
            {
              status: c.status,
              opensAt: c.opensAt,
              closesAt: c.closesAt,
              academicStatus: s.academicStatus,
              programmeId: s.programmeId,
              eligibleProgrammeIds: progIds(c.eligibleProgrammeIds),
              alreadyApplied: m.has(c.id),
            },
            now,
          ),
        })),
    };
  }
  if (!isIn(READERS, actor.role)) fail(403, "Not available for your role.");
  return { items: calls.map((c) => shapeCall(c, count(c.id), count(c.id, "awarded"))) };
}
export async function createCall(
  actor: Actor,
  i: R.CallInput & { eligibleProgrammeIds: string[] },
) {
  manage(actor);
  const bad = R.callProblem(i, new Date());
  if (bad) fail(400, bad);
  if (i.eligibleProgrammeIds.length) {
    const n = await prisma.programme.count({ where: { id: { in: i.eligibleProgrammeIds } } });
    if (n !== new Set(i.eligibleProgrammeIds).size)
      fail(400, "One of the chosen programmes does not exist.");
  }
  const now = new Date();
  const n =
    (await prisma.scholarshipCall.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const c = await prisma.scholarshipCall.create({
    data: {
      code: R.callCode(n, now),
      title: i.title.trim(),
      sponsorName: i.sponsorName.trim(),
      kind: i.kind,
      amountKes: i.amountKes,
      places: i.places,
      semester: i.semester.trim(),
      criteria: i.criteria.trim(),
      needBased: i.needBased,
      eligibleProgrammeIds: i.eligibleProgrammeIds,
      opensAt: i.opensAt,
      closesAt: i.closesAt,
      createdById: actor.id,
    },
  });
  await audit(actor, "SCHOLARSHIP_CALL_OPENED", "ScholarshipCall", c.id, {
    code: c.code,
    amountKes: c.amountKes,
    places: c.places,
  });
  return { id: c.id, code: c.code };
}
export async function closeCall(actor: Actor, id: string, note: string) {
  manage(actor);
  const c = await prisma.scholarshipCall.findUnique({ where: { id } });
  if (!c) fail(404, "That opportunity does not exist.");
  if (c.status !== "open") fail(409, `A ${c.status} opportunity cannot be closed.`);
  if (note.trim().length < 5) fail(400, "Say why you are closing it.");
  await prisma.scholarshipCall.update({ where: { id }, data: { status: "closed" } });
  await audit(actor, "SCHOLARSHIP_CALL_CLOSED", "ScholarshipCall", id, { note: note.trim() });
  return { ok: true };
}
export async function apply(actor: Actor, callId: string, a: R.AppInput) {
  const s = await studentOf(actor);
  const c = await prisma.scholarshipCall.findUnique({ where: { id: callId } });
  if (!c) fail(404, "That opportunity does not exist.");
  const existing = await prisma.scholarshipApplication.findUnique({
    where: { callId_studentId: { callId, studentId: s.id } },
  });
  const e = R.eligibility(
    {
      status: c.status,
      opensAt: c.opensAt,
      closesAt: c.closesAt,
      academicStatus: s.academicStatus,
      programmeId: s.programmeId,
      eligibleProgrammeIds: progIds(c.eligibleProgrammeIds),
      alreadyApplied: !!existing,
    },
    new Date(),
  );
  if (!e.ok) fail(409, e.reasons[0]);
  const bad = R.applicationProblem(a, c.needBased);
  if (bad) fail(400, bad);
  // B8 SCR-031: a double-click must give one application and a clear 409, and two students applying at once must not collide on the code.
  let n = (await prisma.scholarshipApplication.count({ where: { callId } })) + 1;
  let row: { id: string; code: string } | null = null;
  for (let tries = 0; tries < 8 && !row; tries++, n++) {
    try {
      row = await prisma.scholarshipApplication.create({
        data: {
          code: R.appCode(c.code, n),
          callId,
          studentId: s.id,
          statement: a.statement.trim(),
          householdIncomeKes: a.householdIncomeKes,
          dependants: a.dependants,
          referee: a.referee?.trim() || null,
          events: { create: { action: "submitted", actorId: actor.id } },
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      const again = await prisma.scholarshipApplication.findUnique({
        where: { callId_studentId: { callId, studentId: s.id } },
        select: { id: true },
      });
      if (again) fail(409, "You have already applied to this opportunity.");
    }
  }
  if (!row) fail(409, "Please try again in a moment.");
  await audit(actor, "SCHOLARSHIP_APPLIED", "ScholarshipApplication", row.id, { code: row.code });
  return { id: row.id, code: row.code };
}
const shapeApp = (
  a: any,
  c: any,
  who: Map<string, any>,
  student?: { fullName: string; studentNumber: string; programme: string } | null,
  withPrivate = true,
) => ({
  id: a.id,
  code: a.code,
  callId: a.callId,
  callTitle: c?.title ?? "",
  callCode: c?.code ?? "",
  amountKes: c?.amountKes ?? 0,
  statement: a.statement,
  householdIncomeKes: withPrivate ? a.householdIncomeKes : null,
  dependants: a.dependants,
  referee: a.referee,
  status: a.status,
  reviewNote: a.reviewNote,
  reviewedBy: nameOf(who, a.reviewedById),
  reviewedAt: a.reviewedAt,
  awardedKes: a.awardedKes,
  createdAt: a.createdAt,
  student: student ?? null,
});
export async function myApplications(actor: Actor) {
  const s = await studentOf(actor);
  const rows = await prisma.scholarshipApplication.findMany({
    where: { studentId: s.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { call: true, events: { orderBy: { at: "asc" } } },
  });
  const who = await people(rows.map((r) => r.reviewedById));
  return {
    items: rows.map((r) => ({
      ...shapeApp(r, r.call, who),
      events: r.events.map((e) => ({ id: e.id, action: e.action, note: e.note, at: e.at })),
    })),
  };
}
export async function withdraw(actor: Actor, id: string, note: string) {
  const s = await studentOf(actor);
  const a = await prisma.scholarshipApplication.findUnique({ where: { id } });
  if (!a || a.studentId !== s.id) fail(404, "That application does not exist.");
  if (!R.canMove(a.status, "withdrawn"))
    fail(409, `A ${a.status} application cannot be withdrawn.`);
  await prisma.scholarshipApplication.update({
    where: { id },
    data: {
      status: "withdrawn",
      events: { create: { action: "withdrawn", note: note.trim() || null, actorId: actor.id } },
    },
  });
  await audit(actor, "SCHOLARSHIP_WITHDRAWN", "ScholarshipApplication", id);
  return { ok: true };
}
/** Committee view of one call's applications, ranked. Household income is shown to deciders only (not to the auditor view of other fields). */
export async function applicationsFor(actor: Actor, callId: string) {
  if (!isIn(READERS, actor.role)) fail(403, "Not available for your role.");
  const c = await prisma.scholarshipCall.findUnique({ where: { id: callId } });
  if (!c) fail(404, "That opportunity does not exist.");
  const rows = R.rank(
    await prisma.scholarshipApplication.findMany({ where: { callId }, take: 500 }),
    c.needBased,
  );
  const [stu, who] = await Promise.all([
    prisma.student.findMany({
      where: { id: { in: rows.map((r) => r.studentId) } },
      select: {
        id: true,
        fullName: true,
        studentNumber: true,
        programme: { select: { name: true } },
      },
    }),
    people(rows.map((r) => r.reviewedById)),
  ]);
  const sm = new Map(
    stu.map((s) => [
      s.id,
      { fullName: s.fullName, studentNumber: s.studentNumber, programme: s.programme.name },
    ]),
  );
  const awarded = rows.filter((r) => r.status === "awarded").length;
  return {
    call: shapeCall(c, rows.length, awarded),
    items: rows.map((r, i) => ({
      ...shapeApp(r, c, who, sm.get(r.studentId), isIn(MANAGERS, actor.role)),
      rank: i + 1,
    })),
  };
}
export async function decide(
  actor: Actor,
  id: string,
  outcome: "shortlisted" | "awarded" | "declined",
  awardedKes: number | null | undefined,
  note: string,
) {
  const a = await prisma.scholarshipApplication.findUnique({
    where: { id },
    include: { call: true },
  });
  if (!a) fail(404, "That application does not exist.");
  const amount = outcome === "awarded" ? (awardedKes ?? a.call.amountKes) : 0;
  const denied = R.mayAward(actor.role, amount);
  if (denied) fail(403, denied);
  if (!R.canMove(a.status, outcome))
    fail(409, `A ${a.status} application cannot be moved to ${outcome}.`);
  if (note.trim().length < 10) fail(400, "Give a decision note of at least 10 characters.");
  // B8 SCR-031: two people (or one double-click) deciding at the same moment must not award more places than exist.
  // The whole "check the status, count the awards, write the award" step runs under one lock per opportunity.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"scholarship-call:" + a.callId}))`;
    const cur = await tx.scholarshipApplication.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!cur || !R.canMove(cur.status, outcome))
      fail(409, `A ${cur?.status ?? "missing"} application cannot be moved to ${outcome}.`);
    let scholarshipId: string | null = null;
    if (outcome === "awarded") {
      const done = await tx.scholarshipApplication.count({
        where: { callId: a.callId, status: "awarded" },
      });
      const bad = R.awardProblem({
        callAmountKes: a.call.amountKes,
        places: a.call.places,
        awardedSoFar: done,
        awardedKes: amount,
        note,
      });
      if (bad) fail(400, bad);
      const sch = await tx.scholarship.create({
        data: {
          studentId: a.studentId,
          sponsorName: a.call.sponsorName,
          type: a.call.kind,
          amount: amount,
          semester: a.call.semester,
          approvedById: actor.id,
        },
      });
      scholarshipId = sch.id;
    }
    await tx.scholarshipApplication.update({
      where: { id },
      data: {
        status: outcome,
        reviewNote: note.trim(),
        reviewedById: actor.id,
        reviewedAt: new Date(),
        awardedKes: outcome === "awarded" ? amount : null,
        scholarshipId,
        events: { create: { action: outcome, note: note.trim(), actorId: actor.id } },
      },
    });
  });
  await audit(actor, `SCHOLARSHIP_${outcome.toUpperCase()}`, "ScholarshipApplication", id, {
    code: a.code,
    amountKes: amount,
  });
  const st = await prisma.student.findUnique({
    where: { id: a.studentId },
    select: { userId: true },
  });
  await notify(
    [st?.userId],
    `Scholarship application ${outcome}`,
    `Your application ${a.code} for "${a.call.title}" is ${outcome}.`,
  );
  return { ok: true, status: outcome };
}
