// B7 TVC-034 authoritative timetable: versioned slots, clash checks, one published truth per term, and a keyed feed other systems must acknowledge.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-tta-rules.js";

export const WORK = [
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const PUBLISH = ["REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const READ = [...WORK, "QA_OFFICER", "AUDITOR", "TRAINER", "ICT_ADMIN"] as const;

const toSlot = (s: {
  id: string;
  courseId: string;
  trainerId: string | null;
  room: string;
  day: number;
  startMin: number;
  endMin: number;
  mode: string;
  cohort: string;
}): R.Slot => s;
async function loadSlots(versionId: string) {
  return (
    await prisma.b7TimetableSlot.findMany({
      where: { versionId },
      orderBy: [{ day: "asc" }, { startMin: "asc" }],
    })
  ).map(toSlot);
}
export async function board(actor: Actor, term?: string) {
  may(READ, actor, "The timetable is visible to staff.");
  const versions = await prisma.b7TimetableVersion.findMany({
    where: term ? { term } : {},
    orderBy: [{ term: "desc" }, { versionNo: "desc" }],
    take: 40,
  });
  const who = await people(versions.flatMap((v) => [v.createdById, v.publishedById]));
  const counts = await prisma.b7TimetableSlot.groupBy({
    by: ["versionId"],
    _count: { _all: true },
  });
  const keys = await prisma.b7FeedKey.findMany({ orderBy: { createdAt: "desc" } });
  const pub = versions.filter((v) => v.status === "published");
  const acks = await prisma.b7FeedFetch.findMany({
    where: { kind: "ack", keyId: { in: keys.map((k) => k.id) } },
    orderBy: { at: "desc" },
  });
  return {
    canWork: (WORK as readonly string[]).includes(actor.role),
    canPublish: (PUBLISH as readonly string[]).includes(actor.role),
    days: R.DAYS,
    versions: versions.map((v) => ({
      id: v.id,
      term: v.term,
      versionNo: v.versionNo,
      status: v.status,
      slots: counts.find((c) => c.versionId === v.id)?._count._all ?? 0,
      hash: v.hash?.slice(0, 12) ?? null,
      note: v.note,
      createdBy: nameOf(who, v.createdById),
      publishedBy: v.publishedById ? nameOf(who, v.publishedById) : null,
      publishedAt: v.publishedAt,
    })),
    keys: keys.map((k) => {
      const lastAck = acks.find((a) => a.keyId === k.id);
      return {
        id: k.id,
        name: k.name,
        revoked: !!k.revokedAt,
        lastUsedAt: k.lastUsedAt,
        lastAckVersion: lastAck?.versionNo ?? null,
        lastAckAt: lastAck?.at ?? null,
        behind: !k.revokedAt && pub.some((p) => p.versionNo > (lastAck?.versionNo ?? 0)),
      };
    }),
  };
}
export async function choices(actor: Actor) {
  may(WORK, actor, "Only timetable staff choose courses and trainers.");
  const courses = await prisma.course.findMany({
    where: { publishedAt: { not: null } },
    select: { id: true, title: true, trainerId: true },
    orderBy: { title: "asc" },
    take: 400,
  });
  const trainers = await prisma.trainer.findMany({
    select: { id: true, fullName: true },
    orderBy: { fullName: "asc" },
  });
  return {
    courses: courses.map((c) => ({ id: c.id, label: c.title, trainerId: c.trainerId })),
    trainers: trainers.map((t) => ({ id: t.id, label: t.fullName })),
    days: R.DAYS.map((d, i) => ({ id: i + 1, label: d })),
  };
}
export async function createDraft(actor: Actor, term: string, note: string) {
  may(WORK, actor, "Only timetable staff create versions.");
  if (!R.TERM.test(term)) fail(400, "Use a term such as 2027-T1.");
  if (await prisma.b7TimetableVersion.findFirst({ where: { term, status: "draft" } }))
    fail(409, "This term already has a draft. Finish or discard it first.");
  const last = await prisma.b7TimetableVersion.findFirst({
    where: { term },
    orderBy: { versionNo: "desc" },
  });
  const v = await prisma.b7TimetableVersion.create({
    data: {
      term,
      versionNo: (last?.versionNo ?? 0) + 1,
      note: note.trim() || null,
      createdById: actor.id,
    },
  });
  const base = await prisma.b7TimetableVersion.findFirst({ where: { term, status: "published" } });
  if (base) {
    const slots = await loadSlots(base.id);
    if (slots.length)
      await prisma.b7TimetableSlot.createMany({
        data: slots.map((s) => ({
          versionId: v.id,
          courseId: s.courseId,
          trainerId: s.trainerId,
          room: s.room,
          day: s.day,
          startMin: s.startMin,
          endMin: s.endMin,
          mode: s.mode,
          cohort: s.cohort,
        })),
      });
  }
  return { id: v.id, versionNo: v.versionNo, copiedFrom: base?.versionNo ?? null };
}
async function draftOf(id: string) {
  const v = await prisma.b7TimetableVersion.findUnique({ where: { id } });
  if (!v) fail(404, "Version not found.");
  if (v.status !== "draft") fail(409, "Only a draft can be changed.");
  return v;
}
export async function view(actor: Actor, id: string) {
  may(READ, actor, "The timetable is visible to staff.");
  const v = await prisma.b7TimetableVersion.findUnique({ where: { id } });
  if (!v) fail(404, "Version not found.");
  const slots = await prisma.b7TimetableSlot.findMany({
    where: { versionId: id },
    orderBy: [{ day: "asc" }, { startMin: "asc" }],
  });
  const cs = await prisma.course.findMany({
    where: { id: { in: slots.map((s) => s.courseId) } },
    select: { id: true, title: true },
  });
  const ts = await prisma.trainer.findMany({
    where: { id: { in: slots.map((s) => s.trainerId).filter((x): x is string => !!x) } },
    select: { id: true, fullName: true },
  });
  const found = R.clashes(slots.map(toSlot));
  const prev =
    v.versionNo > 1
      ? await prisma.b7TimetableVersion.findFirst({
          where: { term: v.term, versionNo: { lt: v.versionNo } },
          orderBy: { versionNo: "desc" },
        })
      : null;
  const change = prev
    ? R.diff(await loadSlots(prev.id), slots.map(toSlot))
    : { added: [], removed: [] };
  const clashed = new Set(found.flatMap((c) => [slots[c.a].id, slots[c.b].id]));
  return {
    version: { id: v.id, term: v.term, versionNo: v.versionNo, status: v.status },
    slots: slots.map((s) => ({
      id: s.id,
      course: cs.find((c) => c.id === s.courseId)?.title ?? "",
      courseId: s.courseId,
      trainer: ts.find((t) => t.id === s.trainerId)?.fullName ?? "",
      trainerId: s.trainerId,
      room: s.room,
      day: s.day,
      dayLabel: R.DAYS[s.day - 1],
      start: R.hhmm(s.startMin),
      end: R.hhmm(s.endMin),
      mode: s.mode,
      cohort: s.cohort,
      clash: clashed.has(s.id),
    })),
    clashes: found.map((c) => c.detail),
    changes: {
      added: change.added.length,
      removed: change.removed.length,
      against: prev?.versionNo ?? null,
    },
  };
}
export async function addSlot(
  actor: Actor,
  versionId: string,
  i: {
    courseId: string;
    trainerId: string | null;
    room: string;
    day: number;
    start: string;
    end: string;
    mode: string;
    cohort: string;
  },
) {
  may(WORK, actor, "Only timetable staff edit the timetable.");
  await draftOf(versionId);
  const startMin = R.parseTime(i.start);
  const endMin = R.parseTime(i.end);
  if (startMin === null || endMin === null) fail(400, "Enter times as HH:MM.");
  const slot: R.Slot = {
    courseId: i.courseId,
    trainerId: i.trainerId,
    room: i.room.trim(),
    day: i.day,
    startMin,
    endMin,
    mode: i.mode,
    cohort: i.cohort.trim(),
  };
  const bad = R.slotProblem(slot);
  if (bad) fail(400, bad);
  if (!(await prisma.course.findUnique({ where: { id: i.courseId }, select: { id: true } })))
    fail(404, "Choose a course from the list.");
  const row = await prisma.b7TimetableSlot.create({ data: { versionId, ...slot } });
  const clash = R.clashes(await loadSlots(versionId)).filter((c) => c.detail).length;
  return { id: row.id, clashesNow: clash };
}
export async function removeSlot(actor: Actor, slotId: string) {
  may(WORK, actor, "Only timetable staff edit the timetable.");
  const s = await prisma.b7TimetableSlot.findUnique({ where: { id: slotId } });
  if (!s) fail(404, "Session not found.");
  await draftOf(s.versionId);
  await prisma.b7TimetableSlot.delete({ where: { id: slotId } });
  return { removed: true };
}
export async function discard(actor: Actor, id: string) {
  may(WORK, actor, "Only timetable staff discard drafts.");
  await draftOf(id);
  await prisma.b7TimetableSlot.deleteMany({ where: { versionId: id } });
  await prisma.b7TimetableVersion.delete({ where: { id } });
  return { discarded: true };
}
export async function publish(actor: Actor, id: string) {
  may(PUBLISH, actor, "Only the registrar or senior staff publish the timetable.");
  const v = await draftOf(id);
  const slots = await loadSlots(id);
  const bad = R.publishProblem(slots, R.clashes(slots));
  if (bad) fail(409, bad);
  const hash = R.hashOf(slots);
  const now = new Date();
  await prisma.$transaction([
    prisma.b7TimetableVersion.updateMany({
      where: { term: v.term, status: "published" },
      data: { status: "superseded" },
    }),
    prisma.b7TimetableVersion.update({
      where: { id },
      data: { status: "published", hash, publishedById: actor.id, publishedAt: now },
    }),
  ]);
  const trainerIds = [...new Set(slots.map((s) => s.trainerId).filter((x): x is string => !!x))];
  const tr = await prisma.trainer.findMany({
    where: { id: { in: trainerIds } },
    select: { userId: true },
  });
  await notify(
    tr.map((t) => t.userId),
    "Timetable updated",
    `Version ${v.versionNo} of the ${v.term} timetable is now official.`,
  );
  await audit(actor, "TTA_PUBLISH", "B7TimetableVersion", id, {
    versionNo: v.versionNo,
    hash: hash.slice(0, 12),
  });
  return { versionNo: v.versionNo, hash };
}
export async function createKey(actor: Actor, name: string) {
  may(
    ["ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"],
    actor,
    "Only ICT or the registrar issue feed keys.",
  );
  if (name.trim().length < 3) fail(400, "Name the system that will read the feed.");
  const token = R.newKey();
  const row = await prisma.b7FeedKey.create({
    data: { name: name.trim(), tokenHash: R.hashKey(token), createdById: actor.id },
  });
  await audit(actor, "TTA_KEY", "B7FeedKey", row.id);
  return { id: row.id, token, note: "Copy this key now. It is shown once." };
}
export async function revokeKey(actor: Actor, id: string) {
  may(
    ["ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"],
    actor,
    "Only ICT or the registrar revoke feed keys.",
  );
  await prisma.b7FeedKey
    .update({ where: { id }, data: { revokedAt: new Date() } })
    .catch(() => fail(404, "Key not found."));
  return { revoked: true };
}
export async function keyFrom(token: string | undefined) {
  if (!token) return null;
  const k = await prisma.b7FeedKey.findUnique({ where: { tokenHash: R.hashKey(token) } });
  if (!k || k.revokedAt) return null;
  await prisma.b7FeedKey.update({ where: { id: k.id }, data: { lastUsedAt: new Date() } });
  return k;
}
export async function feed(keyId: string, term: string, ifNoneMatch?: string) {
  const v = await prisma.b7TimetableVersion.findFirst({ where: { term, status: "published" } });
  if (!v || !v.hash)
    return { status: 404 as const, body: { message: "No published timetable for that term." } };
  const etag = `"${v.hash}"`;
  await prisma.b7FeedFetch.create({ data: { keyId, kind: "fetch", versionNo: v.versionNo, etag } });
  if (ifNoneMatch === etag) return { status: 304 as const, etag };
  const slots = await prisma.b7TimetableSlot.findMany({
    where: { versionId: v.id },
    orderBy: [{ day: "asc" }, { startMin: "asc" }],
  });
  const cs = await prisma.course.findMany({
    where: { id: { in: slots.map((s) => s.courseId) } },
    select: { id: true, title: true, unit: { select: { code: true } } },
  });
  return {
    status: 200 as const,
    etag,
    body: {
      term: v.term,
      versionNo: v.versionNo,
      hash: v.hash,
      publishedAt: v.publishedAt,
      sessions: slots.map((s) => ({
        courseId: s.courseId,
        courseTitle: cs.find((c) => c.id === s.courseId)?.title,
        unitCode: cs.find((c) => c.id === s.courseId)?.unit.code,
        day: s.day,
        start: R.hhmm(s.startMin),
        end: R.hhmm(s.endMin),
        mode: s.mode,
        room: s.mode === "in_person" ? s.room : null,
        cohort: s.cohort,
      })),
    },
  };
}
export async function ack(keyId: string, term: string, versionNo: number, hash: string) {
  const v = await prisma.b7TimetableVersion.findFirst({ where: { term, versionNo } });
  if (!v || v.status === "draft") fail(404, "No such published version.");
  if (v.hash !== hash) fail(409, "The hash does not match that version. Re-read the feed.");
  await prisma.b7FeedFetch.create({ data: { keyId, kind: "ack", versionNo, etag: `"${hash}"` } });
  return { acknowledged: true, current: v.status === "published" };
}
