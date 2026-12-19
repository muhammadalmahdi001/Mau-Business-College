// B9 — shared helpers for the b9-* services: errors, people names, department lookup, notifications.
import { prisma } from "./prisma.js";

export type Actor = { id: string; role: string };

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export type Person = { id: string; name: string; email: string; role: string; department: string };

/** Names for any kind of user: staff, trainer, student, or the e-mail address as a last resort. */
export async function personMap(ids: (string | null | undefined)[]): Promise<Map<string, Person>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, Person>();
  if (!unique.length) return out;
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      email: true,
      role: true,
      staff: { select: { fullName: true, department: true } },
      trainer: { select: { fullName: true } },
      student: { select: { fullName: true } },
    },
  });
  for (const u of users)
    out.set(u.id, {
      id: u.id,
      name: u.staff?.fullName ?? u.trainer?.fullName ?? u.student?.fullName ?? u.email,
      email: u.email,
      role: u.role as string,
      department: u.staff?.department ?? "",
    });
  return out;
}

export const nameOf = (
  m: Map<string, Person>,
  id: string | null | undefined,
  fallback = "Unknown user",
) => (id ? (m.get(id)?.name ?? fallback) : "");

export async function departmentOf(userId: string): Promise<string> {
  const s = await prisma.staffProfile.findUnique({
    where: { userId },
    select: { department: true },
  });
  return s?.department ?? "";
}

export async function notify(userIds: (string | null | undefined)[], title: string, body: string) {
  for (const userId of new Set(userIds.filter((x): x is string => !!x))) {
    await prisma.notification
      .create({ data: { userId, channel: "in_app", title, body, sentAt: new Date() } })
      .catch(() => null);
  }
}

export async function audit(
  actor: Actor,
  action: string,
  entityId: string,
  detail: Record<string, unknown> = {},
) {
  await prisma.auditLog
    .create({
      data: { userId: actor.id, action, entityType: "b9", entityId, metadata: detail as never },
    })
    .catch(() => null);
}

/** Staff and trainers for pickers. */
export async function staffPicker(q: string) {
  const term = q.trim();
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"] },
      ...(term
        ? {
            OR: [
              { email: { contains: term, mode: "insensitive" } },
              { staff: { fullName: { contains: term, mode: "insensitive" } } },
              { trainer: { fullName: { contains: term, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      email: true,
      role: true,
      staff: { select: { fullName: true, department: true } },
      trainer: { select: { fullName: true } },
    },
    take: 12,
    orderBy: { email: "asc" },
  });
  return users.map((u) => ({
    id: u.id,
    name: u.staff?.fullName ?? u.trainer?.fullName ?? u.email,
    email: u.email,
    role: u.role,
    department: u.staff?.department ?? "",
  }));
}
