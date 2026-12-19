// A34 QUIZ054 — quiz accessibility support: a learner's own display options merged with an approved time accommodation; the take page applies them.
import { prisma } from "./prisma.js";
import { mergeAccessibility, NO_PREFS, validatePrefs } from "./a34-quiz-rules.js";
import { audit, fail } from "./a34-kit.js";

export async function getMyPrefs(userId: string) {
  return {
    ...NO_PREFS,
    ...(await prisma.quizAccessibilityPref.findUnique({
      where: { studentUserId: userId },
      select: { reader: true, largeText: true, reducedMotion: true, highContrast: true },
    })),
  };
}
export async function saveMyPrefs(userId: string, raw: Record<string, unknown>) {
  const v = validatePrefs(raw);
  if (v.errors.length) fail(400, v.errors[0]);
  const row = await prisma.quizAccessibilityPref.upsert({
    where: { studentUserId: userId },
    create: { studentUserId: userId, ...v.clean },
    update: { ...v.clean, updatedAt: new Date() },
  });
  await audit(userId, "QUIZ_ACCESSIBILITY_SAVED", "QuizAccessibilityPref", row.id, v.clean);
  return {
    reader: row.reader,
    largeText: row.largeText,
    reducedMotion: row.reducedMotion,
    highContrast: row.highContrast,
  };
}
/** The merged settings for one sitting: options + approved extra time. Used by the take route and a dedicated endpoint. */
export async function settingsForSitting(userId: string, assessmentId: string) {
  const [pref, acc, a] = await Promise.all([
    prisma.quizAccessibilityPref.findUnique({ where: { studentUserId: userId } }),
    prisma.examAccommodation.findUnique({
      where: { assessmentId_studentUserId: { assessmentId, studentUserId: userId } },
      select: { extraTimeMinutes: true, status: true, notes: true },
    }),
    prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: { durationMinutes: true },
    }),
  ]);
  return mergeAccessibility(pref, acc, a?.durationMinutes ?? null);
}
