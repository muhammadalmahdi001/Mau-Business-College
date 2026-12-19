// A45 AI066 — AI accessibility support: a learner saves how they want AI answers delivered (plain language, screen-reader friendly, brief or detailed, large text, read aloud) and every answer can be adapted to it: long sentences are split, markdown symbols are spoken as words, and the reading grade before and after is reported.
import { prisma } from "./prisma.js";
import {
  adaptReply,
  prefsProblem,
  defaultPrefs,
  readingGrade,
  type AccessPrefs,
} from "./a45-aitrust-rules.js";
import { fail, audit, mustViewAi, type Actor } from "./a45-ai-kit.js";

export async function get(userId: string): Promise<AccessPrefs> {
  const p = await prisma.a45AiTrustAccessPref.findUnique({ where: { userId } }).catch(() => null);
  return p
    ? {
        plainLanguage: p.plainLanguage,
        screenReader: p.screenReader,
        verbosity: p.verbosity,
        readAloud: p.readAloud,
        largeText: p.largeText,
      }
    : defaultPrefs;
}
export async function set(actor: Actor, i: Partial<AccessPrefs>) {
  const bad = prefsProblem(i);
  if (bad) fail(400, bad);
  const cur = await get(actor.id);
  const next = { ...cur, ...i };
  const row = await prisma.a45AiTrustAccessPref.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, ...next },
    update: { ...next, updatedAt: new Date() },
  });
  await audit(actor.id, "ai.access.prefs", "A45AiTrustAccessPref", row.id, next);
  return next;
}
/** Applies a learner's preferences to an answer. Called by the AI routes before they reply. */
export async function adapt(userId: string, text: string) {
  return adaptReply(text, await get(userId));
}
export async function preview(actor: Actor, text: string, prefs?: Partial<AccessPrefs>) {
  if (text.length > 20_000) return fail(400, "Preview at most 20,000 characters.");
  const p = { ...(await get(actor.id)), ...(prefs ?? {}) };
  const bad = prefsProblem(p);
  if (bad) fail(400, bad);
  return adaptReply(text, p);
}
export async function adoption(actor: Actor) {
  mustViewAi(actor);
  const [total, plain, sr, aloud, large] = await Promise.all([
    prisma.a45AiTrustAccessPref.count(),
    prisma.a45AiTrustAccessPref.count({ where: { plainLanguage: true } }),
    prisma.a45AiTrustAccessPref.count({ where: { screenReader: true } }),
    prisma.a45AiTrustAccessPref.count({ where: { readAloud: true } }),
    prisma.a45AiTrustAccessPref.count({ where: { largeText: true } }),
  ]);
  return {
    learnersWithPreferences: total,
    plainLanguage: plain,
    screenReader: sr,
    readAloud: aloud,
    largeText: large,
  };
}
export const gradeOf = (text: string) => readingGrade(text);
