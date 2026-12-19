// A32 ATT012 — attendance thresholds and rules as one validated institution policy (low/critical lines, warning cooldown, exam and certificate minimums, correction window).
import { prisma } from "./prisma.js";
import {
  DEFAULT_ATTENDANCE_POLICY,
  normaliseAttendancePolicy,
  type AttendancePolicy,
} from "./attendance-ops-rules.js";

const KEY = "attendance.policy";
let cache: { at: number; value: AttendancePolicy } | null = null;
export async function getAttendancePolicy(): Promise<AttendancePolicy> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  const value = row ? normaliseAttendancePolicy(row.value) : DEFAULT_ATTENDANCE_POLICY;
  cache = { at: Date.now(), value };
  return value;
}
export async function saveAttendancePolicy(input: unknown, actorId: string) {
  const value = normaliseAttendancePolicy(input);
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: value as object, updatedById: actorId },
    update: { value: value as object, updatedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ATTENDANCE_POLICY_CHANGED",
      entityType: "SystemSetting",
      entityId: KEY,
      metadata: value as object,
    },
  });
  cache = null;
  return value;
}
