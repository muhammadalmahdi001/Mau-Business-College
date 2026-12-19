// A39 ONB001-003/021 — shared mechanics for role onboarding checklists: a versioned template per audience, one checklist per person, ticking items, completion. The student, trainer and administrator onboarding features are services on top of this.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  checklistState,
  templateProblem,
  tickProblem,
  type TemplateItem,
} from "./a39-onb-rules.js";
export type Actor = { id: string; role: string };
export async function ensureTemplate(audience: string, items: TemplateItem[]) {
  const have = await prisma.onboardingTemplate.findFirst({
    where: { audience, status: "active" },
    orderBy: { version: "desc" },
  });
  if (have) return have;
  const bad = templateProblem(items);
  if (bad) throw Object.assign(new Error(bad), { status: 500 });
  return prisma.onboardingTemplate.create({
    data: { audience, version: 1, items: items as never, createdById: "system" },
  });
}
export async function publishTemplate(
  audience: string,
  actor: Actor,
  items: TemplateItem[],
  allowed: string[],
) {
  if (!allowed.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = templateProblem(items);
  if (bad) return fail(400, bad);
  const last = await prisma.onboardingTemplate.findFirst({
    where: { audience },
    orderBy: { version: "desc" },
  });
  await prisma.onboardingTemplate.updateMany({
    where: { audience, status: "active" },
    data: { status: "retired" },
  });
  const row = await prisma.onboardingTemplate.create({
    data: {
      audience,
      version: (last?.version ?? 0) + 1,
      items: items as never,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "ONBOARDING_TEMPLATE_PUBLISHED", "OnboardingTemplate", row.id, {
    audience,
    version: row.version,
  });
  return { audience, version: row.version };
}
export async function start(audience: string, user: Actor, defaults: TemplateItem[]) {
  const t = await ensureTemplate(audience, defaults);
  const row = await prisma.onboardingChecklist.upsert({
    where: { userId_audience: { userId: user.id, audience } },
    create: { userId: user.id, audience, templateVersion: t.version, done: [] as never },
    update: {},
  });
  return view(user.id, audience, row, t);
}
export async function view(
  userId: string,
  audience: string,
  row?: {
    done: unknown;
    templateVersion: number;
    startedAt: Date;
    completedAt: Date | null;
  } | null,
  tpl?: { items: unknown } | null,
) {
  const c =
    row ??
    (await prisma.onboardingChecklist.findUnique({
      where: { userId_audience: { userId, audience } },
    }));
  if (!c) return null;
  const t =
    tpl ??
    (await prisma.onboardingTemplate.findUnique({
      where: { audience_version: { audience, version: c.templateVersion } },
    }));
  const items = (t?.items ?? []) as TemplateItem[];
  return {
    audience,
    templateVersion: c.templateVersion,
    startedAt: c.startedAt,
    completedAt: c.completedAt,
    items: items.map((i) => ({ ...i, done: (c.done as string[]).includes(i.key) })),
    ...checklistState(items, c.done as string[]),
  };
}
export async function tick(
  audience: string,
  user: Actor,
  key: string,
  done = true,
  now = new Date(),
) {
  const c = await prisma.onboardingChecklist.findUnique({
    where: { userId_audience: { userId: user.id, audience } },
  });
  if (!c) return fail(404, "Start your onboarding first.");
  const t = await prisma.onboardingTemplate.findUnique({
    where: { audience_version: { audience, version: c.templateVersion } },
  });
  const items = (t?.items ?? []) as TemplateItem[];
  const bad = tickProblem(items, key);
  if (bad) return fail(400, bad);
  const have = new Set(c.done as string[]);
  done ? have.add(key) : have.delete(key);
  const state = checklistState(items, [...have]);
  await prisma.onboardingChecklist.update({
    where: { id: c.id },
    data: { done: [...have] as never, completedAt: state.complete ? (c.completedAt ?? now) : null },
  });
  if (state.complete && !c.completedAt) {
    await audit(user.id, "ONBOARDING_COMPLETED", "OnboardingChecklist", c.id, { audience });
    await notify(
      user.id,
      "Onboarding complete",
      "You have finished the required onboarding steps. Welcome aboard.",
    );
  }
  return view(user.id, audience);
}
