// A34 STU038 — learning preferences: pace, preferred content format, study days and start hour, daily goal and whether reminders are on. They drive the study-plan suggestions (STU011), reminders (STU015) and lesson ordering.
import { prisma } from "./prisma.js";
import { DEFAULT_PREFS, preferenceProblem } from "./a34-stu-rules.js";
import { audit, fail } from "./a34-kit.js";

export async function getPreferences(userId: string) {
  const p = await prisma.studentPreference.findUnique({ where: { studentUserId: userId } });
  return p
    ? {
        language: p.language,
        pace: p.pace,
        format: p.format,
        studyDays: p.studyDays as number[],
        studyStartHour: p.studyStartHour,
        dailyGoalMinutes: p.dailyGoalMinutes,
        remindersOn: p.remindersOn,
        isDefault: false,
      }
    : { ...DEFAULT_PREFS, isDefault: true };
}
export async function savePreferences(
  userId: string,
  patch: {
    pace?: string;
    format?: string;
    studyDays?: number[];
    studyStartHour?: number | null;
    dailyGoalMinutes?: number | null;
    remindersOn?: boolean;
  },
) {
  const bad = preferenceProblem(patch);
  if (bad) fail(400, bad);
  const cur = await getPreferences(userId);
  const data = {
    pace: patch.pace ?? cur.pace,
    format: patch.format ?? cur.format,
    studyDays: (patch.studyDays ?? cur.studyDays) as unknown as object,
    studyStartHour: patch.studyStartHour === undefined ? cur.studyStartHour : patch.studyStartHour,
    dailyGoalMinutes:
      patch.dailyGoalMinutes === undefined ? cur.dailyGoalMinutes : patch.dailyGoalMinutes,
    remindersOn: patch.remindersOn ?? cur.remindersOn,
    updatedAt: new Date(),
  };
  await prisma.studentPreference.upsert({
    where: { studentUserId: userId },
    create: { studentUserId: userId, language: cur.language, ...data },
    update: data,
  });
  await audit(userId, "LEARNING_PREFERENCES_SAVED", "StudentPreference", userId, patch);
  return getPreferences(userId);
}
