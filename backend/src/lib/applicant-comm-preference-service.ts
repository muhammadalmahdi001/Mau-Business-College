// B2 APP-008 — the applicant chooses how admissions contacts them; every change is kept.
import { prisma } from "./prisma.js";
import { DEFAULT_PREFS, diffPrefs, prefsProblem, type Prefs } from "./comm-preference-rules.js";
import { prefsFor, fail } from "./adm-common.js";

export async function getPrefs(userId: string) {
  const prefs = await prefsFor(userId);
  const history = await prisma.admCommPreferenceChange.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return {
    prefs,
    history: history.map((h) => ({ id: h.id, at: h.createdAt, snapshot: h.snapshot })),
  };
}

export async function savePrefs(userId: string, next: Prefs) {
  const bad = prefsProblem(next);
  if (bad) fail(400, bad);
  const before = await prefsFor(userId);
  const changed = diffPrefs(before, next);
  if (changed.length === 0) return { prefs: before, changed };
  await prisma.admCommPreference.upsert({
    where: { userId },
    create: { userId, ...next },
    update: { ...next },
  });
  await prisma.admCommPreferenceChange.create({ data: { userId, snapshot: { ...next, changed } } });
  return { prefs: next, changed };
}

export const defaults = () => DEFAULT_PREFS;
