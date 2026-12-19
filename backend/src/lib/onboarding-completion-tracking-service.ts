// A39 ONB021 — onboarding completion tracking. For each audience (students, trainers, administrators): how many started, how many finished, the share finished, the item people skip or stall on most, and the list of people who started more than seven days ago and have not finished. nudgeStalled() sends each of them one reminder a week naming their next item.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { checklistState, stalledChecklist, type TemplateItem } from "./a39-onb-rules.js";
const VIEW = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "REGISTRAR",
  "HR_OFFICER",
  "QA_OFFICER",
  "AUDITOR",
  "ICT_ADMIN",
];
export async function summary(actor: { role: string }, now = new Date()) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const out = [];
  for (const audience of ["student", "trainer", "administrator"]) {
    const rows = await prisma.onboardingChecklist.findMany({ where: { audience }, take: 20_000 }),
      tpl = await prisma.onboardingTemplate.findFirst({
        where: { audience, status: "active" },
        orderBy: { version: "desc" },
      });
    const items = (tpl?.items ?? []) as TemplateItem[];
    const finished = rows.filter((r) => r.completedAt).length,
      missed: Record<string, number> = {};
    for (const r of rows) {
      if (r.completedAt) continue;
      const next = checklistState(items, r.done as string[]).next;
      if (next) missed[next.key] = (missed[next.key] ?? 0) + 1;
    }
    const top = Object.entries(missed).sort((a, b) => b[1] - a[1])[0];
    out.push({
      audience,
      started: rows.length,
      finished,
      finishedPct: rows.length ? Math.round((finished / rows.length) * 100) : null,
      stalled: rows.filter((r) => stalledChecklist({ ...r, lastNudgedAt: null }, now)).length,
      mostCommonStall: top
        ? { item: items.find((i) => i.key === top[0])?.title ?? top[0], people: top[1] }
        : null,
    });
  }
  return out;
}
export async function stalled(actor: { role: string }, audience: string, now = new Date()) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.onboardingChecklist.findMany({
    where: {
      audience,
      completedAt: null,
      startedAt: { lt: new Date(now.getTime() - 7 * 86_400_000) },
    },
    orderBy: { startedAt: "asc" },
    take: 200,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, email: true },
  });
  const em = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({
    userId: r.userId,
    email: em.get(r.userId) ?? null,
    startedAt: r.startedAt,
    doneCount: (r.done as string[]).length,
    daysStalled: Math.floor((now.getTime() - r.startedAt.getTime()) / 86_400_000),
  }));
}
export async function nudgeStalled(actor: { id: string; role: string } | null, now = new Date()) {
  if (actor && !["SUPER_ADMIN", "REGISTRAR", "HR_OFFICER", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Not allowed.");
  let sent = 0;
  for (const audience of ["student", "trainer", "administrator"]) {
    const tpl = await prisma.onboardingTemplate.findFirst({
      where: { audience, status: "active" },
      orderBy: { version: "desc" },
    });
    const items = (tpl?.items ?? []) as TemplateItem[];
    const rows = await prisma.onboardingChecklist.findMany({
      where: { audience, completedAt: null },
      take: 1000,
    });
    for (const r of rows) {
      if (!stalledChecklist(r, now)) continue;
      const next = checklistState(items, r.done as string[]).next;
      await notify(
        r.userId,
        "Finish your onboarding",
        next ? `Your next step: ${next.title}.` : "You have a few steps left to finish onboarding.",
      );
      await prisma.onboardingChecklist.update({ where: { id: r.id }, data: { lastNudgedAt: now } });
      sent++;
    }
  }
  if (actor) await audit(actor.id, "ONBOARDING_NUDGED", "OnboardingChecklist", "sweep", { sent });
  return { nudged: sent };
}
