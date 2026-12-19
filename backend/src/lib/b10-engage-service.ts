// B10 — STD-005 registration confirmation slip (issued, versioned, verifiable) and ALU-007 events RSVP + engagement summary.
import { prisma } from "./prisma.js";
import { audit, fail, type Actor } from "./b9-common.js";

const db = prisma as any;
const DAY = 86400000;
const termLabel = (t: { academicYear: string; semesterNumber: number }) =>
  `${t.academicYear} Term ${t.semesterNumber}`;

async function context(actor: Actor) {
  const s = await db.student.findUnique({
    where: { userId: actor.id },
    include: { programme: { select: { name: true } } },
  });
  if (!s) fail(404, "No student record for this account.");
  const term = await db.semesterConfig.findFirst({
    where: { programmeId: s.programmeId, isActive: true },
    orderBy: { startDate: "desc" },
  });
  if (!term) return { s, term: null, units: [] as any[] };
  const en = await db.enrollment.findMany({
    where: { studentId: s.id, semester: termLabel(term), status: { not: "withdrawn" } },
    include: { unit: true, course: { include: { catalogueEntry: true } } },
  });
  const units = en
    .map((e: any) => ({
      code: e.unit.code,
      title: e.unit.title,
      credits: e.creditsAtRegistration ?? e.course?.catalogueEntry?.credits ?? e.unit.creditHours,
    }))
    .sort((a: any, b: any) => a.code.localeCompare(b.code));
  return { s, term, units };
}
const sig = (units: any[]) => units.map((u) => `${u.code}:${u.credits}`).join("|");

export async function slipMine(actor: Actor) {
  const { s, term, units } = await context(actor);
  if (!term)
    return {
      term: null,
      units: [],
      totalCredits: 0,
      slips: [],
      canIssue: false,
      reason: "No active term is set up for your programme.",
    };
  const slips = await db.b10RegistrationSlip.findMany({
    where: { studentId: s.id, termId: term.id },
    orderBy: { version: "desc" },
  });
  const cur = slips.find((x: any) => x.status === "current");
  const changed = cur ? sig(cur.snapshot.units) !== sig(units) : false;
  const inv = await db.invoice
    .findUnique({ where: { studentId_termConfigId: { studentId: s.id, termConfigId: term.id } } })
    .catch(() => null);
  return {
    term: { label: termLabel(term), start: term.startDate, end: term.endDate },
    student: { name: s.fullName, number: s.studentNumber, programme: s.programme.name },
    units,
    totalCredits: units.reduce((a: number, u: any) => a + u.credits, 0),
    invoice: inv ? { due: Number(inv.amountDue), paid: Number(inv.amountPaid) } : null,
    slips: slips.map((x: any) => ({
      reference: x.reference,
      version: x.version,
      status: x.status,
      issuedAt: x.issuedAt,
      units: x.snapshot.units,
      totalCredits: x.snapshot.totalCredits,
    })),
    canIssue: units.length > 0 && (!cur || changed),
    changedSinceIssue: changed,
    reason:
      units.length === 0
        ? "You have not registered for any units this term yet."
        : cur && !changed
          ? "Your slip is up to date."
          : "",
  };
}
export async function slipIssue(actor: Actor) {
  const { s, term, units } = await context(actor);
  if (!term) fail(409, "No active term is set up for your programme.");
  if (!units.length)
    fail(409, "Register for at least one unit before asking for a confirmation slip.");

  const out = await prisma.$transaction(async (tx: any) => {
    const last = await tx.b10RegistrationSlip.findFirst({
      where: { studentId: s.id, termId: term.id },
      orderBy: { version: "desc" },
    });
    if (last && last.status === "current" && sig(last.snapshot.units) === sig(units))
      return { reference: last.reference, version: last.version, reused: true };
    if (last)
      await tx.b10RegistrationSlip.updateMany({
        where: { studentId: s.id, termId: term.id, status: "current" },
        data: { status: "superseded" },
      });
    const version = (last?.version ?? 0) + 1;
    const reference = `REG-${s.studentNumber}-${term.academicYear.replace("/", "")}T${term.semesterNumber}-V${version}`;
    await tx.b10RegistrationSlip.create({
      data: {
        studentId: s.id,
        termId: term.id,
        version,
        reference,
        snapshot: {
          units,
          totalCredits: units.reduce((a: number, u: any) => a + u.credits, 0),
          term: termLabel(term),
          name: s.fullName,
          number: s.studentNumber,
        },
      },
    });
    return { reference, version, reused: false };
  });
  await audit(actor, "b10.slip-issue", out.reference, {});
  return out;
}
export async function slipVerify(reference: string) {
  const sl = await db.b10RegistrationSlip.findUnique({ where: { reference: reference.trim() } });
  if (!sl) return { valid: false, message: "No slip has this reference." };
  const st = await db.student.findUnique({ where: { id: sl.studentId } });
  const term = await db.semesterConfig.findUnique({ where: { id: sl.termId } });
  const en = term
    ? await db.enrollment.findMany({
        where: { studentId: sl.studentId, semester: termLabel(term), status: { not: "withdrawn" } },
        include: { unit: true, course: { include: { catalogueEntry: true } } },
      })
    : [];
  const now = en
    .map((e: any) => ({
      code: e.unit.code,
      credits: e.creditsAtRegistration ?? e.course?.catalogueEntry?.credits ?? e.unit.creditHours,
    }))
    .sort((a: any, b: any) => a.code.localeCompare(b.code));
  const matches = sig(now) === sig(sl.snapshot.units);
  return {
    valid: true,
    reference: sl.reference,
    student: st?.fullName ?? "",
    number: st?.studentNumber ?? "",
    term: sl.snapshot.term,
    version: sl.version,
    status: sl.status,
    issuedAt: sl.issuedAt,
    units: sl.snapshot.units,
    totalCredits: sl.snapshot.totalCredits,
    stillMatchesRegistration: matches,
  };
}

// ---------------------------------------------------------------- ALU-007
export async function events(actor: Actor) {
  const rows = await db.event.findMany({ orderBy: { startsAt: "asc" }, take: 100 });
  const mine = new Map<string, string>(
    (await db.b10EventRsvp.findMany({ where: { userId: actor.id } })).map((r: any) => [
      r.eventId,
      r.status,
    ]),
  );
  const counts = await db.b10EventRsvp.groupBy({
    by: ["eventId"],
    where: { status: "going" },
    _count: { _all: true },
  });
  const c = new Map<string, number>(counts.map((x: any) => [x.eventId, x._count._all]));

  const now = new Date();
  return rows.map((e: any) => ({
    id: e.id,
    title: e.title,
    description: e.description ?? "",
    startsAt: e.startsAt,
    location: e.location ?? "",
    past: e.startsAt < now,
    going: c.get(e.id) ?? 0,
    mine: mine.get(e.id) ?? null,
  }));
}
export async function rsvp(actor: Actor, eventId: string, status: string) {
  if (!["going", "interested", "declined"].includes(status))
    fail(400, "Choose going, interested or not going.");
  const e = await db.event.findUnique({ where: { id: eventId } });
  if (!e) fail(404, "Event not found.");
  if (e.startsAt < new Date()) fail(409, "This event has already taken place.");
  await db.b10EventRsvp.upsert({
    where: { eventId_userId: { eventId, userId: actor.id } },
    create: { eventId, userId: actor.id, status },
    update: { status, updatedAt: new Date() },
  });
  await audit(actor, "b10.event-rsvp", eventId, { status });
  return { ok: true };
}
export async function engagement(actor: Actor) {
  const r = await db.b10EventRsvp.findMany({ where: { userId: actor.id } });
  const ev = new Map<string, any>(
    (await db.event.findMany({ where: { id: { in: r.map((x: any) => x.eventId) } } })).map(
      (e: any) => [e.id, e],
    ),
  );
  const now = new Date();
  const going = r.filter((x: any) => x.status === "going" && ev.get(x.eventId));
  const attended = going.filter((x: any) => ev.get(x.eventId).startsAt < now);
  const upcoming = going.filter((x: any) => ev.get(x.eventId).startsAt >= now);
  const recent = attended.filter(
    (x: any) => +ev.get(x.eventId).startsAt > Date.now() - 365 * DAY,
  ).length;
  const level = recent >= 3 ? "Champion" : recent >= 1 ? "Active" : "Getting started";
  const clubs = await db.clubMembership.findMany({
    where: { student: { userId: actor.id } },
    include: { club: true },
  });
  return {
    attended: attended.length,
    upcoming: upcoming.length,
    last12Months: recent,
    level,
    history: attended
      .map((x: any) => ({ title: ev.get(x.eventId).title, date: ev.get(x.eventId).startsAt }))
      .sort((a: any, b: any) => +new Date(b.date) - +new Date(a.date)),
    clubs: clubs.map((c: any) => c.club.name),
  };
}
export async function attendees(eventId: string) {
  const e = await db.event.findUnique({ where: { id: eventId } });
  if (!e) fail(404, "Event not found.");
  const rs = await db.b10EventRsvp.findMany({ where: { eventId } });
  const us = await db.user.findMany({
    where: { id: { in: rs.map((x: any) => x.userId) } },
    select: { id: true, email: true, role: true },
  });
  const m = new Map<string, any>(us.map((u: any) => [u.id, u]));
  return {
    event: e.title,
    going: rs.filter((x: any) => x.status === "going").length,
    interested: rs.filter((x: any) => x.status === "interested").length,
    rows: rs.map((x: any) => ({
      email: m.get(x.userId)?.email ?? "",
      role: m.get(x.userId)?.role ?? "",
      status: x.status,
    })),
  };
}
