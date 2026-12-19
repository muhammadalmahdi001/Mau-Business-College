import { prisma } from "./prisma.js";
import { AudienceInput, MAX_AUDIENCE, audienceProblem } from "./notification-audience-rules.js";

export class AudienceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "BAD_AUDIENCE") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Resolves a described audience to distinct user ids. Inactive accounts are counted, not messaged. */
export async function resolveAudience(
  a: AudienceInput,
): Promise<{ userIds: string[]; inactive: number; truncated: boolean }> {
  const problem = audienceProblem(a);
  if (problem) throw new AudienceError(problem);
  const kind = a.kind ?? "users";
  let ids: string[] = [];
  if (kind === "users") ids = [...new Set((a.userIds ?? []).map((s) => s.trim()).filter(Boolean))];
  if (kind === "roles") {
    const rows = await prisma.user.findMany({
      where: { role: { in: a.roles as any } },
      select: { id: true },
      take: MAX_AUDIENCE + 1,
    });
    ids = rows.map((r) => r.id);
  }
  if (kind === "course") {
    const rows = await prisma.enrollment.findMany({
      where: { courseId: a.courseId, status: { in: ["in_progress", "completed"] } },
      select: { student: { select: { userId: true } } },
      take: MAX_AUDIENCE * 3,
    });
    ids = [...new Set(rows.map((r) => r.student.userId))];
  }
  const truncated = ids.length > MAX_AUDIENCE;
  ids = ids.slice(0, MAX_AUDIENCE);
  const active = await prisma.user.findMany({
    where: { id: { in: ids }, isActive: true },
    select: { id: true },
  });
  const keep = new Set(active.map((u) => u.id));
  return { userIds: ids.filter((id) => keep.has(id)), inactive: ids.length - keep.size, truncated };
}

export async function previewAudience(a: AudienceInput) {
  const r = await resolveAudience(a);
  const sample = await prisma.user.findMany({
    where: { id: { in: r.userIds.slice(0, 5) } },
    select: { id: true, email: true, role: true },
  });
  return { count: r.userIds.length, inactive: r.inactive, truncated: r.truncated, sample };
}
