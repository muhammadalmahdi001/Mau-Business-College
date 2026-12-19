// A32 EXM045 — examination policy (extra-time cap, dual approval, export limits, retention) held in one validated setting.
import { prisma } from "./prisma.js";
import { DEFAULT_EXAM_POLICY, normaliseExamPolicy, type ExamPolicy } from "./exam-ops-rules.js";

const KEY = "exam.policy";
let cache: { at: number; value: ExamPolicy } | null = null;
export async function getExamPolicy(): Promise<ExamPolicy> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  const value = row ? normaliseExamPolicy(row.value) : DEFAULT_EXAM_POLICY;
  cache = { at: Date.now(), value };
  return value;
}
export async function saveExamPolicy(input: unknown, actorId: string) {
  const value = normaliseExamPolicy(input);
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: value as object, updatedById: actorId },
    update: { value: value as object, updatedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_POLICY_CHANGED",
      entityType: "SystemSetting",
      entityId: KEY,
      metadata: value as object,
    },
  });
  cache = null;
  return value;
}
