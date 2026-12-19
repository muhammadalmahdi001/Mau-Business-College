// A41 GAM015 — leaderboard privacy settings. Each learner controls whether they appear (default no), under which nickname (never an email or ID number, and never their real name unless they choose to type it), and whether their point total is shown next to the nickname. Leaving removes them immediately; the nickname is cleared when they leave. Staff can see only the count of opted-in learners, never who.
import { prisma } from "./prisma.js";
import { aliasProblem } from "./a41-gam-rules.js";
import { audit, fail, mustBeStudent, type Actor } from "./a41-kit.js";
export async function get(actor: Actor) {
  const st = await mustBeStudent(actor),
    p = await prisma.leaderboardPreference.findUnique({ where: { studentId: st.id } });
  return {
    optedIn: p?.optedIn ?? false,
    alias: p?.alias ?? null,
    showPoints: p?.showPoints ?? true,
    note: "Only your nickname is shown to others. You can leave at any time.",
  };
}
export async function set(
  actor: Actor,
  o: { optedIn?: boolean; alias?: string; showPoints?: boolean },
) {
  const st = await mustBeStudent(actor),
    prev = await prisma.leaderboardPreference.findUnique({ where: { studentId: st.id } }),
    optedIn = o.optedIn ?? prev?.optedIn ?? false,
    alias =
      o.optedIn === false ? null : o.alias !== undefined ? o.alias.trim() : (prev?.alias ?? null);
  if (optedIn) {
    if (!alias) return fail(400, "Choose a nickname to join.");
    const bad = aliasProblem(alias);
    if (bad) return fail(400, bad);
    const taken = await prisma.leaderboardPreference.findFirst({
      where: {
        alias: { equals: alias, mode: "insensitive" },
        studentId: { not: st.id },
        optedIn: true,
      },
    });
    if (taken) return fail(409, "That nickname is taken. Try another.");
  }
  const row = await prisma.leaderboardPreference.upsert({
    where: { studentId: st.id },
    create: { studentId: st.id, optedIn, alias, showPoints: o.showPoints ?? true },
    update: {
      optedIn,
      alias,
      ...(o.showPoints !== undefined ? { showPoints: o.showPoints } : {}),
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "LEADERBOARD_PREF_SET", "LeaderboardPreference", row.id, { optedIn });
  return { optedIn: row.optedIn, alias: row.alias, showPoints: row.showPoints };
}
export async function optInCount(actor: Actor) {
  if (!["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "PRINCIPAL", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  return { optedIn: await prisma.leaderboardPreference.count({ where: { optedIn: true } }) };
}
