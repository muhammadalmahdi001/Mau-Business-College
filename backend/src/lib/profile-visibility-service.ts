// A36 IAM045 — profile visibility. Each person chooses who sees their profile (everyone, people in my courses, staff only, nobody) and which details show (email, phone, photo, last seen). Reading someone else's profile goes through this service, which returns only the fields their setting allows to that viewer; staff always see contact details, the person always sees everything.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { visibilityProblem, visibleFields } from "./a36-iam-rules.js";
const DEF = {
  level: "my_courses",
  showEmail: false,
  showPhone: false,
  showPhoto: true,
  showLastSeen: false,
};
const STAFF = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "HR_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "ADMISSIONS_OFFICER",
  "COUNSELLOR",
  "LIBRARIAN",
];
export async function getMine(userId: string) {
  const r = await prisma.profileVisibility.findUnique({ where: { userId } });
  return r
    ? {
        level: r.level,
        showEmail: r.showEmail,
        showPhone: r.showPhone,
        showPhoto: r.showPhoto,
        showLastSeen: r.showLastSeen,
      }
    : DEF;
}
export async function saveMine(userId: string, patch: Partial<typeof DEF>) {
  if (patch.level) {
    const bad = visibilityProblem(patch.level);
    if (bad) return fail(400, bad);
  }
  const v = { ...(await getMine(userId)), ...patch };
  await prisma.profileVisibility.upsert({
    where: { userId },
    create: { userId, ...v },
    update: { ...v, updatedAt: new Date() },
  });
  return v;
}
async function sharesCourse(a: string, b: string) {
  const [sa, sb, ta, tb] = await Promise.all([
    prisma.student.findUnique({ where: { userId: a }, select: { id: true } }),
    prisma.student.findUnique({ where: { userId: b }, select: { id: true } }),
    prisma.trainer.findUnique({ where: { userId: a }, select: { id: true } }),
    prisma.trainer.findUnique({ where: { userId: b }, select: { id: true } }),
  ]);
  const ids = async (s: typeof sa, t: typeof ta) =>
    new Set([
      ...(s
        ? (
            await prisma.enrollment.findMany({
              where: { studentId: s.id, courseId: { not: null } },
              select: { courseId: true },
              take: 200,
            })
          ).map((e) => e.courseId as string)
        : []),
      ...(t
        ? (
            await prisma.courseTrainer
              .findMany({ where: { trainerId: t.id }, select: { courseId: true }, take: 200 })
              .catch(() => [])
          ).map((e) => e.courseId)
        : []),
    ]);
  const [x, y] = [await ids(sa, ta), await ids(sb, tb)];
  for (const c of x) if (y.has(c)) return true;
  return false;
}
/** What `viewer` may see of `subjectId`. */
export async function viewProfile(viewer: { id: string; role: string }, subjectId: string) {
  const u = await prisma.user.findUnique({
    where: { id: subjectId },
    select: {
      id: true,
      email: true,
      phone: true,
      role: true,
      lastLoginAt: true,
      student: { select: { fullName: true } },
      trainer: { select: { fullName: true, photoUrl: true } },
    },
  });
  if (!u) return fail(404, "Profile not found.");
  const self = viewer.id === subjectId,
    staff = STAFF.includes(viewer.role);
  const f = visibleFields(await getMine(subjectId), {
    self,
    staff,
    sharesCourse: self || staff ? true : await sharesCourse(viewer.id, subjectId),
  });
  const p = u.student
    ? { fullName: u.student.fullName, photoUrl: null as string | null }
    : u.trainer;
  return {
    id: u.id,
    name: f.name ? (p?.fullName ?? null) : null,
    role: f.role ? u.role : null,
    email: f.email ? u.email : null,
    phone: f.phone ? u.phone : null,
    photoUrl: f.photo ? (p?.photoUrl ?? null) : null,
    lastSeen: f.lastSeen ? u.lastLoginAt : null,
  };
}
