// A34 STU040 — language preferences: the learner picks English, Kiswahili or French; reminders (STU015) and new-message notices (STU029) are delivered in that language; the choice is returned to the app so screens can follow it.
import { prisma } from "./prisma.js";
import { LANGS, messageNotice, preferenceProblem } from "./a34-stu-rules.js";
import { audit, fail } from "./a34-kit.js";

export const supportedLanguages = () =>
  [
    { code: "en", name: "English" },
    { code: "sw", name: "Kiswahili" },
    { code: "fr", name: "Français" },
  ].filter((l) => (LANGS as readonly string[]).includes(l.code));
export async function getLanguage(userId: string) {
  return (
    (
      await prisma.studentPreference.findUnique({
        where: { studentUserId: userId },
        select: { language: true },
      })
    )?.language ?? "en"
  );
}
export async function setLanguage(userId: string, language: string) {
  const bad = preferenceProblem({ language });
  if (bad) fail(400, bad);
  await prisma.studentPreference.upsert({
    where: { studentUserId: userId },
    create: { studentUserId: userId, language, studyDays: [1, 2, 3, 4, 5] as unknown as object },
    update: { language, updatedAt: new Date() },
  });
  await audit(userId, "LANGUAGE_PREFERENCE_SET", "StudentPreference", userId, { language });
  return { language, supported: supportedLanguages() };
}
/** The notice a recipient should see for "you have a new message", in their language. */
export async function newMessageNotice(recipientUserId: string) {
  return messageNotice(await getLanguage(recipientUserId));
}
