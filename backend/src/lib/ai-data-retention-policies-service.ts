// A45 AI064 — AI data-retention policies: an administrator sets how many days AI conversations are kept, overall or for one role; a sweep deletes older conversations (except those under review), a dry run shows what it would delete, and learners' own shorter choices are honoured.
import { prisma } from "./prisma.js";
import {
  policyDaysFor,
  retainProblem,
  effectiveDays,
  cutoff,
  RETAIN_DEFAULT,
  type PolicyRow,
} from "./a45-aitrust-rules.js";
import { heldConversationIds } from "./ai-hallucination-reporting-service.js";
import { fail, audit, mustAdminAi, mustViewAi, type Actor } from "./a45-ai-kit.js";

const rows = async (): Promise<PolicyRow[]> =>
  (await prisma.a45AiTrustRetentionPolicy.findMany({ take: 200 }).catch(() => [])).map((r) => ({
    scope: r.scope,
    role: r.role,
    days: r.days,
  }));
export async function policyDays(role: string, scope = "conversations") {
  return policyDaysFor(await rows(), role, scope);
}
export async function set(actor: Actor, i: { scope?: string; role?: string | null; days: number }) {
  mustAdminAi(actor);
  const bad = retainProblem(i.days);
  if (bad || i.days == null) fail(400, bad ?? "Give the number of days.");
  const scope = i.scope ?? "all";
  if (!["all", "conversations", "usage_logs"].includes(scope))
    fail(400, "Scope must be all, conversations or usage_logs.");
  const role = i.role ?? null;
  const hit = await prisma.a45AiTrustRetentionPolicy.findFirst({ where: { scope, role } });
  const row = hit
    ? await prisma.a45AiTrustRetentionPolicy.update({
        where: { id: hit.id },
        data: { days: i.days, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.a45AiTrustRetentionPolicy.create({
        data: { scope, role, days: i.days, updatedById: actor.id },
      });
  await audit(actor.id, "ai.retention.set", "A45AiTrustRetentionPolicy", row.id, {
    scope,
    role,
    days: i.days,
  });
  return row;
}
export async function remove(actor: Actor, id: string) {
  mustAdminAi(actor);
  const r = await prisma.a45AiTrustRetentionPolicy.deleteMany({ where: { id } });
  return r.count ? { removed: true, fallbackDays: RETAIN_DEFAULT } : fail(404, "Policy not found.");
}
export async function list(actor: Actor) {
  mustViewAi(actor);
  return {
    default: RETAIN_DEFAULT,
    policies: await prisma.a45AiTrustRetentionPolicy.findMany({
      orderBy: [{ scope: "asc" }, { role: "asc" }],
      take: 200,
    }),
  };
}
/** Deletes conversations past their retention. With dryRun it only counts. */
export async function sweep(actor: Actor | null, dryRun: boolean, now = new Date()) {
  if (actor) mustAdminAi(actor);
  const pol = await rows();
  const users = await prisma.user
    .findMany({ where: { aiSessions: { some: {} } }, select: { id: true, role: true }, take: 5000 })
    .catch(() => [] as { id: string; role: string }[]);
  let conversations = 0,
    held = 0,
    messages = 0;
  for (const u of users) {
    const own = await prisma.a45AiTrustHistorySetting.findUnique({ where: { userId: u.id } });
    const days = effectiveDays(
      policyDaysFor(pol, u.role, "conversations"),
      own?.retainDays ?? null,
    );
    const old = await prisma.aiConversation.findMany({
      where: { userId: u.id, startedAt: { lt: cutoff(now, days) } },
      select: { id: true },
      take: 2000,
    });
    if (!old.length) continue;
    const s = await heldConversationIds(u.id);
    const split = old.map((o) => o.id).filter((i) => !s.has(i));
    held += old.length - split.length;
    if (dryRun) {
      conversations += split.length;
      continue;
    }
    if (split.length) {
      messages += (await prisma.aiMessage.deleteMany({ where: { conversationId: { in: split } } }))
        .count;
      conversations += (await prisma.aiConversation.deleteMany({ where: { id: { in: split } } }))
        .count;
    }
  }
  if (!dryRun && actor)
    await audit(actor.id, "ai.retention.sweep", "AiConversation", "all", {
      conversations,
      messages,
      held,
    });
  return { dryRun, conversations, messages, keptForReview: held };
}
let timer: NodeJS.Timeout | null = null;
export const startAiRetentionSweep = () => {
  if (timer) return;
  timer = setInterval(() => {
    if (new Date().getUTCHours() === 3) void sweep(null, false).catch(() => undefined);
  }, 3_600_000);
  timer.unref?.();
};
