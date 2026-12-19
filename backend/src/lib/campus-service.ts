// A38 LMS004 — multi-campus and learning-centre support. A campus has its own time zone; a learner belongs to one campus at a time (moving ends the old membership); staff may serve several.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { campusProblem, MEMBER_KINDS } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"];
export async function create(
  actor: { id: string; role: string },
  c: { code: string; name: string; address?: string; timeZone?: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const code = c.code.trim().toUpperCase(),
    bad = campusProblem(code, c.name, c.timeZone ?? "Africa/Nairobi");
  if (bad) return fail(400, bad);
  if (await prisma.campus.findUnique({ where: { code } }))
    return fail(409, "That campus code is taken.");
  const row = await prisma.campus.create({
    data: {
      code,
      name: c.name.trim(),
      address: c.address?.trim() || null,
      timeZone: c.timeZone ?? "Africa/Nairobi",
    },
  });
  await audit(actor.id, "CAMPUS_CREATED", "Campus", row.id, { code });
  return row;
}
export async function setActive(actor: { id: string; role: string }, id: string, active: boolean) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.campus.updateMany({ where: { id }, data: { active } });
  if (!r.count) return fail(404, "No such campus.");
  await audit(actor.id, active ? "CAMPUS_OPENED" : "CAMPUS_CLOSED", "Campus", id);
  return { id, active };
}
export const list = () => prisma.campus.findMany({ orderBy: { code: "asc" }, take: 100 });
export async function assign(
  actor: { id: string; role: string },
  campusId: string,
  userId: string,
  kind: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!MEMBER_KINDS.includes(kind)) return fail(400, "Kind is student, staff or head.");
  const [c, u] = await Promise.all([
    prisma.campus.findUnique({ where: { id: campusId } }),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true } }),
  ]);
  if (!c || !c.active) return fail(404, "That campus is not open.");
  if (!u) return fail(404, "User not found.");
  if (kind === "student")
    await prisma.campusMember.updateMany({
      where: { userId, kind: "student", endedAt: null },
      data: { endedAt: now },
    });
  else if (
    await prisma.campusMember.findFirst({ where: { userId, campusId, kind, endedAt: null } })
  )
    return fail(409, "Already attached to this campus.");
  const row = await prisma.campusMember.create({ data: { campusId, userId, kind, since: now } });
  await audit(actor.id, "CAMPUS_MEMBER_ASSIGNED", "Campus", campusId, { userId, kind });
  return row;
}
export async function release(
  actor: { id: string; role: string },
  memberId: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.campusMember.updateMany({
    where: { id: memberId, endedAt: null },
    data: { endedAt: now },
  });
  if (!r.count) return fail(404, "No active membership.");
  return { released: true };
}
export async function offerProgramme(
  actor: { id: string; role: string },
  campusId: string,
  programmeId: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!(await prisma.programme.findUnique({ where: { id: programmeId }, select: { id: true } })))
    return fail(404, "Programme not found.");
  return prisma.campusProgramme.upsert({
    where: { campusId_programmeId: { campusId, programmeId } },
    create: { campusId, programmeId },
    update: {},
  });
}
export async function roster(actor: { role: string }, campusId: string) {
  if (!ADMINS.includes(actor.role) && actor.role !== "QA_OFFICER") return fail(403, "Not allowed.");
  const members = await prisma.campusMember.findMany({
    where: { campusId, endedAt: null },
    take: 2000,
  });
  return {
    campusId,
    students: members.filter((m) => m.kind === "student").length,
    staff: members.filter((m) => m.kind !== "student").length,
    members: members.slice(0, 500),
  };
}
export async function mine(userId: string) {
  const ms = await prisma.campusMember.findMany({ where: { userId, endedAt: null }, take: 10 });
  const cs = await prisma.campus.findMany({ where: { id: { in: ms.map((m) => m.campusId) } } });
  return ms.map((m) => ({
    kind: m.kind,
    since: m.since,
    campus: cs.find((c) => c.id === m.campusId) ?? null,
  }));
}
export async function programmes(campusId: string) {
  const links = await prisma.campusProgramme.findMany({ where: { campusId }, take: 200 });
  return prisma.programme.findMany({
    where: { id: { in: links.map((l) => l.programmeId) } },
    take: 200,
  });
}
