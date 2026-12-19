// B6 ALU-008 contact preferences and EMP-011 data-sharing notices and authorisation.
// Contact preferences are one row per user, with a history of changes. The same engine answers "may we send this?" for every broadcast and survey invite.
// Data-sharing: the Principal, Deputy or Registrar publishes a versioned notice; an employer accepts the current version; only then can the attachment officer
// authorise categories of information for one placement, with an expiry. Employer-facing code asks `employerMayView` before returning anything about a trainee.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { canActAsManager, seatOf } from "./b6-org.js";
import * as R from "./b6-pref-rules.js";

export const STAFF_VIEW = [
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "QA_OFFICER",
  "AUDITOR",
  "SUPER_ADMIN",
] as const;
export const APPROVERS = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"] as const;
export const DRAFTERS = [
  "REGISTRAR",
  "QA_OFFICER",
  "ATTACHMENT_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const AUTHORISERS = ["ATTACHMENT_OFFICER", "SUPER_ADMIN"] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);

const rowToPref = (r: any): R.Pref =>
  R.normalise({
    email: r.email,
    sms: r.sms,
    inApp: r.inApp,
    topics: (r.topics as Record<string, boolean>) ?? {},
    frequency: r.frequency,
    pausedUntil: r.pausedUntil,
  });
export async function prefOf(userId: string): Promise<R.Pref> {
  const row = await prisma.b6ContactPref.findUnique({ where: { userId } });
  return row ? rowToPref(row) : R.defaultPref();
}
/** Used by broadcasts and survey invites. Returns the decision for every user in one query. */
export async function decideMany(
  userIds: string[],
  purpose: string,
  now = new Date(),
): Promise<Map<string, R.Decision>> {
  const rows = await prisma.b6ContactPref.findMany({ where: { userId: { in: userIds } } });
  const m = new Map(rows.map((r) => [r.userId, rowToPref(r)]));
  return new Map(userIds.map((id) => [id, R.decide(m.get(id) ?? null, purpose, now)]));
}

export async function myPrefs(actor: Actor) {
  const row = await prisma.b6ContactPref.findUnique({ where: { userId: actor.id } });
  const p = row ? rowToPref(row) : R.defaultPref();
  const hist = await prisma.b6PrefHistory.findMany({
    where: { userId: actor.id },
    orderBy: { at: "desc" },
    take: 8,
  });
  return {
    recorded: !!row,
    pref: { ...p, pausedUntil: p.pausedUntil },
    topics: R.TOPICS,
    frequencies: R.FREQUENCIES,
    history: hist.map((h) => ({ at: h.at, before: h.before, after: h.after })),
    serviceNote:
      "Service notices, such as a corrected record or a security alert, always reach your portal inbox.",
  };
}
export async function savePrefs(
  actor: Actor,
  input: {
    email: boolean;
    sms: boolean;
    inApp: boolean;
    topics: Record<string, boolean>;
    frequency: string;
    pausedUntil: Date | null;
  },
) {
  const now = new Date();
  const next = R.tidy(R.normalise(input));
  const bad = R.prefProblem(next, now);
  if (bad) fail(400, bad);
  if (next.sms) {
    const u = await prisma.user.findUnique({ where: { id: actor.id }, select: { phone: true } });
    const prof = await prisma.b6AlumniProfile.findUnique({
      where: { userId: actor.id },
      select: { phone: true },
    });
    if (!u?.phone && !prof?.phone)
      fail(400, "Add a phone number to your profile before choosing text messages.");
  }
  const before = await prefOf(actor.id);
  await prisma.b6ContactPref.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, ...pickPref(next) },
    update: pickPref(next),
  });
  await prisma.b6PrefHistory.create({
    data: {
      userId: actor.id,
      changedById: actor.id,
      before: before as never,
      after: next as never,
    },
  });
  await audit(actor, "CONTACT_PREFS_CHANGED", "B6ContactPref", actor.id, {
    topicsOff: Object.entries(next.topics)
      .filter(([, v]) => !v)
      .map(([k]) => k),
    channels: R.channelsOf(next),
  });
  return { ok: true, pref: next };
}
const pickPref = (p: R.Pref) => ({
  email: p.email,
  sms: p.sms,
  inApp: p.inApp,
  topics: p.topics as never,
  frequency: p.frequency,
  pausedUntil: p.pausedUntil,
});

export async function prefCoverage(actor: Actor) {
  if (!isIn(STAFF_VIEW, actor.role)) fail(403, "Not available for your role.");
  const [alumni, rows] = await Promise.all([
    prisma.user.findMany({ where: { role: "ALUMNUS", isActive: true }, select: { id: true } }),
    prisma.b6ContactPref.findMany({}),
  ]);
  const ids = new Set(alumni.map((a) => a.id));
  const prefs = rows.filter((r) => ids.has(r.userId)).map(rowToPref);
  return {
    alumni: R.coverage(prefs, alumni.length),
    note: "Counts of fewer than 5 people are hidden so that nobody can be picked out.",
  };
}

// ---- notices
const shapeNotice = (n: any, who: Map<string, any>, acks = 0) => ({
  id: n.id,
  version: n.version,
  title: n.title,
  body: n.body,
  categories: n.categories as R.NoticeCat[],
  status: n.status,
  createdBy: nameOf(who, n.createdById),
  approvedBy: nameOf(who, n.approvedById),
  publishedAt: n.publishedAt,
  retiredAt: n.retiredAt,
  createdAt: n.createdAt,
  acknowledgedBy: acks,
});
export async function noticeOptions(actor: Actor) {
  if (!isIn(STAFF_VIEW, actor.role)) fail(403, "Not available for your role.");
  return {
    categories: R.CATEGORIES,
    neverShared: R.NEVER_SHARED,
    canDraft: isIn(DRAFTERS, actor.role),
    canApprove: isIn(APPROVERS, actor.role),
    canAuthorise: isIn(AUTHORISERS, actor.role),
  };
}
export async function listNotices(actor: Actor) {
  if (!isIn(STAFF_VIEW, actor.role)) fail(403, "Not available for your role.");
  const rows = await prisma.b6SharingNotice.findMany({ orderBy: { version: "desc" }, take: 50 });
  const [who, acks] = await Promise.all([
    people(rows.flatMap((r) => [r.createdById, r.approvedById])),
    prisma.b6NoticeAck.groupBy({ by: ["noticeId"], _count: { _all: true } }),
  ]);
  const ac = new Map(acks.map((a) => [a.noticeId, a._count._all]));
  const employers = await prisma.employer.count();
  return { items: rows.map((r) => shapeNotice(r, who, ac.get(r.id) ?? 0)), employers };
}
export async function draftNotice(
  actor: Actor,
  n: { title: string; body: string; categories: R.NoticeCat[] },
) {
  if (!isIn(DRAFTERS, actor.role)) fail(403, "Your role cannot draft a data-sharing notice.");
  const bad = R.noticeProblem(n);
  if (bad) fail(400, bad);
  const last = await prisma.b6SharingNotice.findFirst({
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const row = await prisma.b6SharingNotice.create({
    data: {
      version: (last?.version ?? 0) + 1,
      title: n.title.trim(),
      body: n.body.trim(),
      categories: n.categories as never,
      createdById: actor.id,
    },
  });
  await audit(actor, "SHARING_NOTICE_DRAFTED", "B6SharingNotice", row.id, { version: row.version });
  return { id: row.id, version: row.version };
}
export async function publishNotice(actor: Actor, id: string) {
  if (!isIn(APPROVERS, actor.role))
    fail(
      403,
      "Only the Principal, Deputy Principal or Registrar can publish a data-sharing notice.",
    );
  const n = await prisma.b6SharingNotice.findUnique({ where: { id } });
  if (!n) fail(404, "That notice does not exist.");
  if (n.status !== "draft") fail(409, `A ${n.status} notice cannot be published.`);
  if (n.createdById === actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "You drafted this notice; someone else must publish it.");
  const now = new Date();
  await prisma.$transaction([
    prisma.b6SharingNotice.updateMany({
      where: { status: "published" },
      data: { status: "retired", retiredAt: now },
    }),
    prisma.b6SharingNotice.update({
      where: { id },
      data: { status: "published", approvedById: actor.id, publishedAt: now },
    }),
  ]);
  await audit(actor, "SHARING_NOTICE_PUBLISHED", "B6SharingNotice", id, { version: n.version });
  const owners = await prisma.user.findMany({
    where: { role: "EMPLOYER", isActive: true },
    select: { id: true },
    take: 500,
  });
  await notify(
    owners.map((o) => o.id),
    "New data-sharing notice",
    `Version ${n.version} of the data-sharing notice is published. Please read and accept it in your employer portal.`,
  );
  return { ok: true, version: n.version };
}
export async function discardNotice(actor: Actor, id: string) {
  if (!isIn(DRAFTERS, actor.role)) fail(403, "Your role cannot discard a notice.");
  const n = await prisma.b6SharingNotice.findUnique({ where: { id } });
  if (!n) fail(404, "That notice does not exist.");
  if (n.status !== "draft") fail(409, "Only a draft can be discarded.");
  await prisma.b6SharingNotice.delete({ where: { id } });
  await audit(actor, "SHARING_NOTICE_DISCARDED", "B6SharingNotice", id, {});
  return { ok: true };
}
/** Who has not yet accepted the current notice. */
export async function pendingAcks(actor: Actor) {
  if (!isIn(STAFF_VIEW, actor.role)) fail(403, "Not available for your role.");
  const cur = await prisma.b6SharingNotice.findFirst({ where: { status: "published" } });
  if (!cur) return { notice: null, items: [] };
  const [emps, acks] = await Promise.all([
    prisma.employer.findMany({
      select: {
        id: true,
        name: true,
        sector: true,
        placements: { where: { status: { in: ["pending", "active"] } }, select: { id: true } },
      },
    }),
    prisma.b6NoticeAck.findMany({ where: { noticeId: cur.id } }),
  ]);
  const done = new Set(acks.map((a) => a.employerId));
  return {
    notice: { id: cur.id, version: cur.version },
    items: emps
      .filter((e) => !done.has(e.id))
      .map((e) => ({
        id: e.id,
        name: e.name,
        sector: e.sector,
        openPlacements: e.placements.length,
      }))
      .sort((a, b) => b.openPlacements - a.openPlacements),
  };
}

// ---- employer side
export async function employerNotice(actor: Actor) {
  const seat = await seatOf(actor);
  const cur = await prisma.b6SharingNotice.findFirst({ where: { status: "published" } });
  if (!cur) return { notice: null, accepted: false, seat };
  const ack = await prisma.b6NoticeAck.findUnique({
    where: { noticeId_employerId: { noticeId: cur.id, employerId: seat.employerId } },
  });
  const who = await people([ack?.userId]);
  return {
    notice: {
      id: cur.id,
      version: cur.version,
      title: cur.title,
      body: cur.body,
      categories: cur.categories as R.NoticeCat[],
      publishedAt: cur.publishedAt,
      neverShared: R.NEVER_SHARED,
    },
    accepted: !!ack,
    acceptedBy: ack ? nameOf(who, ack.userId, "your organisation") : null,
    acceptedAt: ack?.at ?? null,
    canAccept: canActAsManager(seat),
    seat,
  };
}
export async function acceptNotice(actor: Actor, noticeId: string) {
  const seat = await seatOf(actor);
  if (!canActAsManager(seat))
    fail(403, "Only an owner or manager can accept the notice for your organisation.");
  const n = await prisma.b6SharingNotice.findUnique({ where: { id: noticeId } });
  if (!n) fail(404, "That notice does not exist.");
  if (n.status !== "published")
    fail(409, "That notice is no longer current. Reload to see the current one.");
  const hit = await prisma.b6NoticeAck.findUnique({
    where: { noticeId_employerId: { noticeId, employerId: seat.employerId } },
  });
  if (hit) fail(409, "Your organisation has already accepted this notice.");
  await prisma.b6NoticeAck.create({
    data: { noticeId, employerId: seat.employerId, userId: actor.id },
  });
  await audit(actor, "SHARING_NOTICE_ACCEPTED", "B6SharingNotice", noticeId, {
    employerId: seat.employerId,
    version: n.version,
  });
  return { ok: true };
}
export async function employerSharing(actor: Actor) {
  const seat = await seatOf(actor);
  const now = new Date();
  const rows = await prisma.b6SharingAuth.findMany({
    where: { employerId: seat.employerId },
    orderBy: { grantedAt: "desc" },
    take: 200,
  });
  const pls = await prisma.attachmentPlacement.findMany({
    where: { id: { in: rows.map((r) => r.placementId) } },
    select: { id: true, student: { select: { fullName: true } } },
  });
  const pm = new Map(pls.map((p) => [p.id, p.student.fullName]));
  return {
    items: rows.map((r) => ({
      id: r.id,
      trainee: pm.get(r.placementId) ?? "—",
      categories: (r.categories as string[]).map(
        (c) => R.CATEGORIES.find((x) => x.id === c)?.label ?? c,
      ),
      grantedAt: r.grantedAt,
      expiresAt: r.expiresAt,
      state: r.revokedAt
        ? "revoked"
        : r.expiresAt.getTime() <= now.getTime()
          ? "expired"
          : "active",
      revokeReason: r.revokeReason,
    })),
  };
}

// ---- authorisation by the attachment officer
export async function placementsForSharing(actor: Actor) {
  if (!isIn(STAFF_VIEW, actor.role)) fail(403, "Not available for your role.");
  const cur = await prisma.b6SharingNotice.findFirst({ where: { status: "published" } });
  const pls = await prisma.attachmentPlacement.findMany({
    where: { status: { in: ["pending", "active", "completed"] } },
    orderBy: { startDate: "desc" },
    take: 300,
    select: {
      id: true,
      employerId: true,
      status: true,
      startDate: true,
      endDate: true,
      student: { select: { fullName: true, studentNumber: true } },
      employer: { select: { name: true } },
    },
  });
  const [auths, acks] = await Promise.all([
    prisma.b6SharingAuth.findMany({ where: { placementId: { in: pls.map((p) => p.id) } } }),
    cur ? prisma.b6NoticeAck.findMany({ where: { noticeId: cur.id } }) : Promise.resolve([]),
  ]);
  const now = new Date();
  const acked = new Set(acks.map((a) => a.employerId));
  return {
    notice: cur
      ? { id: cur.id, version: cur.version, categories: cur.categories as R.NoticeCat[] }
      : null,
    items: pls.map((p) => {
      const mine = auths.filter((a) => a.placementId === p.id);
      const act = mine.filter((a) => !a.revokedAt && a.expiresAt.getTime() > now.getTime());
      return {
        id: p.id,
        student: p.student.fullName,
        studentNumber: p.student.studentNumber,
        employer: p.employer.name,
        employerId: p.employerId,
        status: p.status,
        startDate: p.startDate,
        endDate: p.endDate,
        employerAccepted: acked.has(p.employerId),
        shared: [...new Set(act.flatMap((a) => a.categories as string[]))],
        activeAuthId: act[0]?.id ?? null,
        defaultExpiry: R.defaultExpiry(p.endDate),
      };
    }),
  };
}
export async function authorise(
  actor: Actor,
  placementId: string,
  input: { categories: string[]; expiresAt: Date },
) {
  if (!isIn(AUTHORISERS, actor.role))
    fail(403, "Only the attachment officer can authorise sharing.");
  const pl = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: { employerId: true, startDate: true, endDate: true, status: true },
  });
  if (!pl) fail(404, "That placement does not exist.");
  const cur = await prisma.b6SharingNotice.findFirst({ where: { status: "published" } });
  if (!cur) fail(409, "No data-sharing notice is published yet. Publish one first.");
  const ack = await prisma.b6NoticeAck.findUnique({
    where: { noticeId_employerId: { noticeId: cur.id, employerId: pl.employerId } },
  });
  if (!ack) fail(409, "The employer has not accepted the current data-sharing notice yet.");
  const bad = R.authProblem(
    { categories: input.categories, expiresAt: input.expiresAt },
    { categories: cur.categories as R.NoticeCat[] },
    pl,
    new Date(),
  );
  if (bad) fail(400, bad);
  const row = await prisma.b6SharingAuth.create({
    data: {
      employerId: pl.employerId,
      placementId,
      noticeId: cur.id,
      categories: input.categories as never,
      grantedById: actor.id,
      expiresAt: input.expiresAt,
    },
  });
  await audit(actor, "SHARING_AUTHORISED", "B6SharingAuth", row.id, {
    placementId,
    categories: input.categories,
    expiresAt: input.expiresAt,
  });
  return { id: row.id };
}
export async function revoke(actor: Actor, id: string, reason: string) {
  if (!isIn([...AUTHORISERS, ...APPROVERS], actor.role))
    fail(403, "Your role cannot withdraw sharing.");
  const a = await prisma.b6SharingAuth.findUnique({ where: { id } });
  if (!a) fail(404, "That authorisation does not exist.");
  if (a.revokedAt) fail(409, "Already withdrawn.");
  if (reason.trim().length < 15) fail(400, "Say why, in at least 15 characters.");
  await prisma.b6SharingAuth.update({
    where: { id },
    data: { revokedAt: new Date(), revokedById: actor.id, revokeReason: reason.trim() },
  });
  await audit(actor, "SHARING_REVOKED", "B6SharingAuth", id, { placementId: a.placementId });
  return { ok: true };
}
/** The gate other employer-facing services call before returning trainee information. */
export async function employerMayView(
  employerId: string,
  placementId: string,
  category: string,
  now = new Date(),
): Promise<boolean> {
  const rows = await prisma.b6SharingAuth.findMany({ where: { employerId, placementId } });
  return R.allowedNow(
    rows.map((r) => ({
      categories: r.categories as string[],
      expiresAt: r.expiresAt,
      revokedAt: r.revokedAt,
    })),
    category,
    now,
  );
}
export async function allowedCategories(
  employerId: string,
  placementId: string,
  now = new Date(),
): Promise<string[]> {
  const rows = await prisma.b6SharingAuth.findMany({ where: { employerId, placementId } });
  const live = rows.filter((r) => !r.revokedAt && r.expiresAt.getTime() > now.getTime());
  return [...new Set(live.flatMap((r) => r.categories as string[]))];
}
