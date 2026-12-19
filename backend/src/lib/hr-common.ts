// B2 HR — shared helpers for the hr-* services.
import { prisma } from "./prisma.js";

export type Actor = { id: string; role: string };
export const HR_ROLES = ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const isHr = (role: string) => (HR_ROLES as readonly string[]).includes(role);

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export const dayStart = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export async function people(
  ids: (string | null | undefined)[],
): Promise<Map<string, { name: string; email: string; role: string }>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, { name: string; email: string; role: string }>();
  if (!unique.length) return out;
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      email: true,
      role: true,
      staff: { select: { fullName: true } },
      trainer: { select: { fullName: true } },
    },
  });
  for (const u of users)
    out.set(u.id, {
      name: u.staff?.fullName ?? u.trainer?.fullName ?? u.email,
      email: u.email,
      role: u.role,
    });
  return out;
}

export const nameOf = (
  m: Map<string, { name: string }>,
  id: string | null | undefined,
  fallback = "",
) => (id ? (m.get(id)?.name ?? fallback) : fallback);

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
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) {
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: `B2_HR_${action}`,
        entityType,
        entityId,
        metadata: metadata as never,
      },
    })
    .catch(() => null);
}

/** Staff people a screen may pick: anyone with a staff profile or a trainer record. */
export async function staffDirectory(q: string) {
  const term = q.trim();
  const rows = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER", "OBSERVER"] },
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
      staff: { select: { fullName: true, department: true, title: true } },
      trainer: { select: { fullName: true } },
    },
    orderBy: { email: "asc" },
    take: 30,
  });
  return rows.map((u) => ({
    id: u.id,
    name: u.staff?.fullName ?? u.trainer?.fullName ?? u.email,
    email: u.email,
    role: u.role,
    department: u.staff?.department ?? null,
    title: u.staff?.title ?? null,
  }));
}
