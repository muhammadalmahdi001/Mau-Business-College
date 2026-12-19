// B6 alumni portal: ALU-001 profile, ALU-005 career opportunities, ALU-009 data-correction requests, ALU-010 restricted analytics.
// The profile is the alumnus's own record (a first copy is made from the student record). Opportunities are posted by the career officer or an employer and
// published only after review; a fee-charging listing is refused. Corrections are decided by the career officer (own details) or the Registrar (college record) within 14 days.
// Analytics return counts and rates only, hide groups under five, and log every view.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { seatOf, canActAsManager } from "./b6-org.js";
import * as R from "./b6-alu-rules.js";

export const STAFF = ["CAREER_OFFICER", "REGISTRAR", "SUPER_ADMIN"] as const;
export const ANALYTICS = [
  "CAREER_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "REGISTRAR",
  "SUPER_ADMIN",
] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);

// ---- profile
async function ensureProfile(actor: Actor) {
  const have = await prisma.b6AlumniProfile.findUnique({ where: { userId: actor.id } });
  if (have) return have;
  const st = await prisma.student
    .findUnique({
      where: { userId: actor.id },
      select: {
        id: true,
        fullName: true,
        programmeId: true,
        certificates: { orderBy: { issuedAt: "desc" }, take: 1, select: { issuedAt: true } },
      },
    })
    .catch(() => null);
  const u = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { email: true, phone: true },
  });
  return prisma.b6AlumniProfile.create({
    data: {
      userId: actor.id,
      studentId: st?.id ?? null,
      displayName: st?.fullName ?? u?.email.split("@")[0] ?? "Alumnus",
      programmeId: st?.programmeId ?? null,
      graduationYear: (st as any)?.certificates?.[0]?.issuedAt?.getUTCFullYear?.() ?? null,
      phone: u?.phone ?? null,
    },
  });
}
const shapeProfile = (p: any, programme: string | null) => ({
  displayName: p.displayName,
  graduationYear: p.graduationYear,
  programme,
  employmentStatus: p.employmentStatus,
  employerName: p.employerName,
  jobTitle: p.jobTitle,
  industry: p.industry,
  location: p.location,
  phone: p.phone,
  bio: p.bio,
  directoryOptIn: p.directoryOptIn,
  mentorOptIn: p.mentorOptIn,
  firstJobAt: p.firstJobAt,
  employmentConfirmedAt: p.employmentConfirmedAt,
  stale: R.profileStale(p.employmentConfirmedAt, new Date()),
  ...R.completeness(p),
});
export async function myProfile(actor: Actor) {
  const p = await ensureProfile(actor);
  const prog = p.programmeId
    ? await prisma.programme.findUnique({ where: { id: p.programmeId }, select: { name: true } })
    : null;
  return {
    profile: shapeProfile(p, prog?.name ?? null),
    statuses: R.EMPLOYMENT,
    note: "Your phone number is never shown to other alumni, students or employers.",
  };
}
export async function saveProfile(actor: Actor, i: R.Profile) {
  await ensureProfile(actor);
  const bad = R.profileProblem(i, new Date());
  if (bad) fail(400, bad);
  const phone = i.phone ? R.normalisePhone(i.phone) : null;
  const now = new Date();
  await prisma.b6AlumniProfile.update({
    where: { userId: actor.id },
    data: {
      displayName: i.displayName.trim(),
      graduationYear: i.graduationYear,
      employmentStatus: i.employmentStatus,
      employerName: i.employerName?.trim() || null,
      jobTitle: i.jobTitle?.trim() || null,
      industry: i.industry?.trim() || null,
      location: i.location?.trim() || null,
      phone,
      bio: i.bio?.trim() || null,
      directoryOptIn: i.directoryOptIn,
      mentorOptIn: i.mentorOptIn,
      firstJobAt: i.firstJobAt,
      employmentConfirmedAt: i.employmentStatus === "unknown" ? null : now,
    },
  });
  await audit(actor, "ALUMNI_PROFILE_SAVED", "B6AlumniProfile", actor.id, {
    status: i.employmentStatus,
  });
  return { ok: true };
}
/** "Still correct?" button: re-confirms the stored employment details without changing them. */
export async function confirmEmployment(actor: Actor) {
  const p = await ensureProfile(actor);
  if (p.employmentStatus === "unknown") fail(409, "Tell us what you are doing now first.");
  await prisma.b6AlumniProfile.update({
    where: { userId: actor.id },
    data: { employmentConfirmedAt: new Date() },
  });
  return { ok: true };
}
export async function directory(
  actor: Actor,
  q: { year?: number; industry?: string; mentors?: boolean },
) {
  if (!["ALUMNUS", "STUDENT", "CAREER_OFFICER", "SUPER_ADMIN"].includes(actor.role))
    fail(403, "Not available for your role.");
  const rows = await prisma.b6AlumniProfile.findMany({
    where: {
      directoryOptIn: true,
      ...(q.year ? { graduationYear: q.year } : {}),
      ...(q.industry ? { industry: { contains: q.industry, mode: "insensitive" as const } } : {}),
      ...(q.mentors ? { mentorOptIn: true } : {}),
    },
    orderBy: { displayName: "asc" },
    take: 200,
  });
  const progs = await prisma.programme.findMany({
    where: { id: { in: rows.map((r) => r.programmeId).filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  const pm = new Map(progs.map((p) => [p.id, p.name]));
  return {
    items: rows
      .filter((r) => r.userId !== actor.id)
      .map((r) => ({
        name: r.displayName,
        graduationYear: r.graduationYear,
        programme: r.programmeId ? (pm.get(r.programmeId) ?? null) : null,
        industry: r.industry,
        jobTitle: r.jobTitle,
        employer: r.employerName,
        location: r.location,
        mentor: r.mentorOptIn,
      })),
  };
}

// ---- opportunities
const shapeOpp = (o: any, who: Map<string, any>, interested = 0, mine = false) => ({
  id: o.id,
  code: o.code,
  title: o.title,
  kind: o.kind,
  organisation: o.organisation,
  description: o.description,
  location: o.location,
  industry: o.industry,
  applyBy: o.applyBy,
  contactEmail: o.contactEmail,
  status: o.status,
  postedBy: nameOf(who, o.postedById),
  reviewNote: o.reviewNote,
  createdAt: o.createdAt,
  interested,
  interestedByMe: mine,
});
export async function opportunityOptions() {
  return { kinds: R.OPP_KINDS };
}
export async function board(actor: Actor) {
  if (!["ALUMNUS", "CAREER_OFFICER", "SUPER_ADMIN", "REGISTRAR"].includes(actor.role))
    fail(403, "Not available for your role.");
  const now = new Date();
  const rows = await prisma.b6Opportunity.findMany({
    where: { status: "published", applyBy: { gt: now } },
    orderBy: { applyBy: "asc" },
    take: 200,
  });
  const ints = await prisma.b6OpportunityInterest.findMany({
    where: { opportunityId: { in: rows.map((r) => r.id) }, status: { not: "withdrawn" } },
  });
  const who = await people(rows.map((r) => r.postedById));
  return {
    items: rows.map((o) =>
      shapeOpp(
        o,
        who,
        ints.filter((i) => i.opportunityId === o.id).length,
        ints.some((i) => i.opportunityId === o.id && i.userId === actor.id),
      ),
    ),
  };
}
export async function postOpportunity(
  actor: Actor,
  i: {
    title: string;
    kind: string;
    organisation?: string;
    description: string;
    location?: string | null;
    industry?: string | null;
    applyBy: Date;
    contactEmail?: string | null;
  },
) {
  const isEmp = actor.role === "EMPLOYER";
  if (!isEmp && !isIn(["CAREER_OFFICER", "SUPER_ADMIN"], actor.role))
    fail(403, "Only the career officer or an employer can post opportunities.");
  let organisation = i.organisation ?? "";
  let employerId: string | null = null;
  if (isEmp) {
    const seat = await seatOf(actor);
    if (!canActAsManager(seat))
      fail(403, "Only an owner or manager can post for your organisation.");
    organisation = seat.employerName;
    employerId = seat.employerId;
  }
  const bad = R.opportunityProblem(
    {
      title: i.title,
      kind: i.kind,
      organisation,
      description: i.description,
      applyBy: i.applyBy,
      contactEmail: i.contactEmail ?? null,
    },
    new Date(),
  );
  if (bad) fail(400, bad);
  const now = new Date();
  const n =
    (await prisma.b6Opportunity.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const auto = !isEmp; // the career officer's own postings are published at once; an employer's wait for review
  const row = await prisma.b6Opportunity.create({
    data: {
      code: R.oppCode(n, now),
      title: i.title.trim(),
      kind: i.kind,
      organisation: organisation.trim(),
      employerId,
      description: i.description.trim(),
      location: i.location?.trim() || null,
      industry: i.industry?.trim() || null,
      applyBy: i.applyBy,
      contactEmail: i.contactEmail?.trim() || null,
      status: auto ? "published" : "pending",
      postedById: actor.id,
      ...(auto ? { reviewedById: actor.id, reviewedAt: now } : {}),
    },
  });
  await audit(actor, "OPPORTUNITY_POSTED", "B6Opportunity", row.id, {
    code: row.code,
    status: row.status,
  });
  if (!auto) {
    const co = await prisma.user.findMany({
      where: { role: "CAREER_OFFICER", isActive: true },
      select: { id: true },
    });
    await notify(
      co.map((c) => c.id),
      "Opportunity waiting for review",
      `${organisation} posted "${row.title}".`,
    );
  }
  return { id: row.id, code: row.code, status: row.status };
}
export async function moderationQueue(actor: Actor) {
  if (!isIn(["CAREER_OFFICER", "SUPER_ADMIN"], actor.role))
    fail(403, "Only the career officer reviews opportunities.");
  const rows = await prisma.b6Opportunity.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
  });
  const [ints, who] = await Promise.all([
    prisma.b6OpportunityInterest.groupBy({
      by: ["opportunityId"],
      where: { status: { not: "withdrawn" } },
      _count: { _all: true },
    }),
    people(rows.flatMap((r) => [r.postedById, r.reviewedById])),
  ]);
  const im = new Map(ints.map((i) => [i.opportunityId, i._count._all]));
  return {
    items: rows.map((o) => shapeOpp(o, who, im.get(o.id) ?? 0)),
    tally: {
      pending: rows.filter((o) => o.status === "pending").length,
      published: rows.filter((o) => R.isOpen(o, new Date())).length,
    },
  };
}
export async function reviewOpportunity(actor: Actor, id: string, approve: boolean, note: string) {
  if (!isIn(["CAREER_OFFICER", "SUPER_ADMIN"], actor.role))
    fail(403, "Only the career officer reviews opportunities.");
  const o = await prisma.b6Opportunity.findUnique({ where: { id } });
  if (!o) fail(404, "That opportunity does not exist.");
  if (o.status !== "pending") fail(409, `A ${o.status} opportunity cannot be reviewed.`);
  if (!approve && note.trim().length < 15)
    fail(400, "Tell the poster why, in at least 15 characters.");
  if (approve && o.applyBy.getTime() <= Date.now()) fail(409, "The deadline has already passed.");
  await prisma.b6Opportunity.update({
    where: { id },
    data: {
      status: approve ? "published" : "rejected",
      reviewedById: actor.id,
      reviewedAt: new Date(),
      reviewNote: note.trim() || null,
    },
  });
  await audit(
    actor,
    approve ? "OPPORTUNITY_APPROVED" : "OPPORTUNITY_REJECTED",
    "B6Opportunity",
    id,
    {},
  );
  await notify(
    [o.postedById],
    `Opportunity ${approve ? "published" : "not published"}: ${o.title}`,
    approve ? "Alumni can now see it." : note.trim(),
  );
  return { ok: true };
}
export async function closeOpportunity(actor: Actor, id: string) {
  const o = await prisma.b6Opportunity.findUnique({ where: { id } });
  if (!o) fail(404, "That opportunity does not exist.");
  if (o.postedById !== actor.id && !isIn(["CAREER_OFFICER", "SUPER_ADMIN"], actor.role))
    fail(403, "Only the poster or the career officer can close it.");
  if (!["published", "pending"].includes(o.status)) fail(409, "Already closed.");
  await prisma.b6Opportunity.update({ where: { id }, data: { status: "closed" } });
  return { ok: true };
}
export async function expressInterest(actor: Actor, id: string, note: string | null, on: boolean) {
  if (actor.role !== "ALUMNUS") fail(403, "Only alumni can register interest.");
  const o = await prisma.b6Opportunity.findUnique({ where: { id } });
  if (!o || !R.isOpen(o, new Date())) fail(409, "That opportunity is no longer open.");
  await prisma.b6OpportunityInterest.upsert({
    where: { opportunityId_userId: { opportunityId: id, userId: actor.id } },
    create: {
      opportunityId: id,
      userId: actor.id,
      note: note?.trim() || null,
      status: on ? "interested" : "withdrawn",
    },
    update: { status: on ? "interested" : "withdrawn", note: note?.trim() || null },
  });
  return { ok: true };
}
/** For the poster: how many alumni are interested. Names are shown to the career officer only, and only for the opportunities they review. */
export async function interested(actor: Actor, id: string) {
  const o = await prisma.b6Opportunity.findUnique({ where: { id } });
  if (!o) fail(404, "That opportunity does not exist.");
  if (!isIn(["CAREER_OFFICER", "SUPER_ADMIN"], actor.role))
    fail(403, "Only the career officer can see who is interested.");
  const rows = await prisma.b6OpportunityInterest.findMany({
    where: { opportunityId: id, status: "interested" },
    orderBy: { createdAt: "asc" },
  });
  const ps = await prisma.b6AlumniProfile.findMany({
    where: { userId: { in: rows.map((r) => r.userId) } },
    select: { userId: true, displayName: true },
  });
  const nm = new Map(ps.map((p) => [p.userId, p.displayName]));
  return {
    items: rows.map((r) => ({
      name: nm.get(r.userId) ?? "Alumnus",
      note: r.note,
      at: r.createdAt,
    })),
  };
}

// ---- corrections
const FIELD_LABEL = new Map(R.FIELDS.map((f) => [f.id as string, f.label]));
export async function correctionOptions(actor: Actor) {
  const p = actor.role === "ALUMNUS" ? await ensureProfile(actor) : null;
  const st = p?.studentId
    ? await prisma.student.findUnique({ where: { id: p.studentId }, select: { fullName: true } })
    : null;
  const cur: Record<string, string | null> = p
    ? {
        phone: p.phone,
        employerName: p.employerName,
        jobTitle: p.jobTitle,
        location: p.location,
        bio: p.bio,
        fullName: st?.fullName ?? p.displayName,
        graduationYear: p.graduationYear ? String(p.graduationYear) : null,
      }
    : {};
  return { fields: R.FIELDS, current: cur, days: R.CORRECTION_DAYS };
}
export async function myCorrections(actor: Actor) {
  if (actor.role !== "ALUMNUS") fail(403, "This is for alumni.");
  const rows = await prisma.b6DataCorrection.findMany({
    where: { userId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return {
    items: rows.map((r) => ({
      id: r.id,
      code: r.code,
      field: FIELD_LABEL.get(r.field) ?? r.field,
      currentValue: r.currentValue,
      requestedValue: r.requestedValue,
      status: r.status,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
      dueBy: r.dueBy,
      appliedAt: r.appliedAt,
    })),
  };
}
export async function submitCorrection(
  actor: Actor,
  i: { field: string; requestedValue: string; reason: string },
) {
  if (actor.role !== "ALUMNUS") fail(403, "This is for alumni.");
  const opts = await correctionOptions(actor);
  const open = await prisma.b6DataCorrection.findMany({
    where: { userId: actor.id, status: { in: ["submitted", "in_review", "approved"] } },
    select: { field: true },
  });
  const bad = R.correctionProblem(
    {
      field: i.field,
      current: opts.current[i.field] ?? null,
      requested: i.requestedValue,
      reason: i.reason,
    },
    open.map((o) => o.field),
  );
  if (bad) fail(400, bad);
  const now = new Date();
  const n =
    (await prisma.b6DataCorrection.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const row = await prisma.b6DataCorrection.create({
    data: {
      code: R.correctionCode(n, now),
      userId: actor.id,
      field: i.field,
      currentValue: opts.current[i.field] ?? null,
      requestedValue: i.requestedValue.trim(),
      reason: i.reason.trim(),
      dueBy: new Date(now.getTime() + R.CORRECTION_DAYS * R.DAY),
    },
  });
  await audit(actor, "ALUMNI_CORRECTION_REQUESTED", "B6DataCorrection", row.id, {
    code: row.code,
    field: i.field,
  });
  const to = await prisma.user.findMany({
    where: { role: { in: R.reviewerRoles(i.field) as never[] }, isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    to.map((u) => u.id),
    `Data correction ${row.code}`,
    "An alumnus asked for a detail to be corrected. It must be answered within 14 days.",
  );
  return { id: row.id, code: row.code, dueBy: row.dueBy };
}
export async function correctionQueue(actor: Actor) {
  if (!isIn(STAFF, actor.role)) fail(403, "Not available for your role.");
  const rows = await prisma.b6DataCorrection.findMany({
    orderBy: [{ status: "asc" }, { dueBy: "asc" }],
    take: 300,
  });
  const [who, profs] = await Promise.all([
    people(rows.map((r) => r.reviewedById)),
    prisma.b6AlumniProfile.findMany({
      where: { userId: { in: rows.map((r) => r.userId) } },
      select: { userId: true, displayName: true },
    }),
  ]);
  const nm = new Map(profs.map((p) => [p.userId, p.displayName]));
  const now = new Date();
  const items = rows
    .filter((r) => R.reviewerRoles(r.field).includes(actor.role) || actor.role === "SUPER_ADMIN")
    .map((r) => ({
      id: r.id,
      code: r.code,
      alumnus: nm.get(r.userId) ?? "Alumnus",
      field: FIELD_LABEL.get(r.field) ?? r.field,
      official: !!R.FIELDS.find((f) => f.id === r.field)?.official,
      currentValue: r.currentValue,
      requestedValue: r.requestedValue,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt,
      ...R.correctionClock(r.status, r.dueBy, now),
      decidedBy: nameOf(who, r.reviewedById),
      decisionNote: r.decisionNote,
      appliedAt: r.appliedAt,
    }));
  return {
    items,
    tally: {
      open: items.filter((i) => i.open).length,
      overdue: items.filter((i) => i.overdue).length,
    },
  };
}
export async function decideCorrection(actor: Actor, id: string, approve: boolean, note: string) {
  const c = await prisma.b6DataCorrection.findUnique({ where: { id } });
  if (!c) fail(404, "That request does not exist.");
  const bad = R.decisionProblem(actor.role, c.field, c.status, approve, note);
  if (bad) fail(c.status === "submitted" || c.status === "in_review" ? 403 : 409, bad);
  if (!approve) {
    await prisma.b6DataCorrection.update({
      where: { id },
      data: {
        status: "rejected",
        reviewedById: actor.id,
        reviewedAt: new Date(),
        decisionNote: note.trim(),
      },
    });
  } else {
    const p = await prisma.b6AlumniProfile.findUnique({ where: { userId: c.userId } });
    if (!p) fail(409, "The alumnus has no profile to correct.");
    const v = c.requestedValue;
    const patch: Record<string, unknown> = {};
    if (c.field === "phone") patch.phone = R.normalisePhone(v);
    else if (c.field === "graduationYear") patch.graduationYear = Number(v);
    else if (c.field === "fullName") patch.displayName = v;
    else patch[c.field] = v;
    await prisma.$transaction([
      prisma.b6AlumniProfile.update({ where: { userId: c.userId }, data: patch }),
      ...(c.field === "fullName" && p.studentId
        ? [prisma.student.update({ where: { id: p.studentId }, data: { fullName: v } })]
        : []),
      prisma.b6DataCorrection.update({
        where: { id },
        data: {
          status: "applied",
          reviewedById: actor.id,
          reviewedAt: new Date(),
          decisionNote: note.trim() || null,
          appliedAt: new Date(),
        },
      }),
    ]);
  }
  await audit(
    actor,
    approve ? "ALUMNI_CORRECTION_APPLIED" : "ALUMNI_CORRECTION_REJECTED",
    "B6DataCorrection",
    id,
    { field: c.field },
  );
  await notify(
    [c.userId],
    approve ? "Your correction was made" : "Your correction was not made",
    approve
      ? `The ${FIELD_LABEL.get(c.field) ?? c.field} on your record now reads as you asked.`
      : note.trim(),
  );
  return { ok: true };
}

// ---- analytics
export async function analytics(actor: Actor, f: { year?: number; programmeId?: string }) {
  if (!isIn(ANALYTICS, actor.role))
    fail(403, "Alumni analytics are restricted to authorised staff.");
  const now = new Date();
  const ps = await prisma.b6AlumniProfile.findMany({
    where: {
      ...(f.year ? { graduationYear: f.year } : {}),
      ...(f.programmeId ? { programmeId: f.programmeId } : {}),
    },
    select: {
      programmeId: true,
      graduationYear: true,
      employmentStatus: true,
      employmentConfirmedAt: true,
      firstJobAt: true,
      directoryOptIn: true,
    },
  });
  const rows: R.Row[] = ps.map((p) => ({
    programmeId: p.programmeId,
    graduationYear: p.graduationYear,
    employmentStatus: p.employmentStatus,
    directoryOptIn: p.directoryOptIn,
    confirmedAt: p.employmentConfirmedAt,
    monthsToJob:
      p.firstJobAt && p.graduationYear
        ? Math.max(
            0,
            Math.round(
              (p.firstJobAt.getTime() - Date.UTC(p.graduationYear, 11, 1)) / (30.4 * R.DAY),
            ),
          )
        : null,
  }));
  const out = R.analyse(rows, now);
  const progs = await prisma.programme.findMany({ select: { id: true, name: true } });
  const pm = new Map(progs.map((p) => [p.id, p.name]));
  await prisma.b6AnalyticsAccess.create({
    data: { userId: actor.id, view: "alumni-outcomes", filters: f as never },
  });
  await audit(actor, "ALUMNI_ANALYTICS_VIEWED", "B6AnalyticsAccess", actor.id, {
    year: f.year ?? null,
    programmeId: f.programmeId ?? null,
  });
  return {
    ...out,
    byProgramme: out.byProgramme.map((g) => ({ ...g, label: pm.get(g.key) ?? "Not recorded" })),
    programmes: progs,
  };
}
export async function analyticsAccessLog(actor: Actor) {
  if (!isIn(["PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"], actor.role))
    fail(403, "Only senior staff can see who looked at alumni analytics.");
  const rows = await prisma.b6AnalyticsAccess.findMany({ orderBy: { at: "desc" }, take: 100 });
  const who = await people(rows.map((r) => r.userId));
  return {
    items: rows.map((r) => ({
      at: r.at,
      who: nameOf(who, r.userId),
      role: who.get(r.userId)?.role ?? "",
      view: r.view,
      filters: r.filters,
    })),
  };
}
