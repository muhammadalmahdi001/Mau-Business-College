import { redactSubject } from "./subject-redaction.js";
// B2 governance — shared helpers.
import { prisma } from "./prisma.js";

export type Actor = { id: string; role: string };
export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
export async function people(ids: (string | null | undefined)[]) {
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
      .create({
        data: { userId, channel: "in_app", title: redactSubject(title), body, sentAt: new Date() },
      })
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
        action: `B2_GOV_${action}`,
        entityType,
        entityId,
        metadata: metadata as never,
      },
    })
    .catch(() => null);
}
export const dayStartUtc = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const BOARD_ROLES = [
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
