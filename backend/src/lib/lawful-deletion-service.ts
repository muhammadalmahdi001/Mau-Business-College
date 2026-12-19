// A37 SEC044 — lawful data deletion and retention. Each record class has a rule (how long, what happens after, on what basis). Operational classes that are safe to process automatically
// (failed sign-ins, puzzles, SSO states, CSP reports, abuse events, MFA challenges, delivered sign-out notices, closed alerts) are deleted when past retention; every other class is
// "review" only — listed for a person to decide. A legal hold on a class freezes it. Runs only for enabled rules, nightly, and every run is counted and audited. Dry-run shows what would go.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { heldClasses as dprHeldClasses } from "./b4-dpr-service.js";
import {
  cutoff,
  dueForAction,
  heldClasses,
  holdProblem,
  retentionRuleProblem,
  type RetRule,
} from "./a37-sec-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER", "REGISTRAR"];
type Counter = {
  count: (before: Date) => Promise<number>;
  remove: (before: Date) => Promise<number>;
};
const del = (
  m: { count: (a: never) => Promise<number>; deleteMany: (a: never) => Promise<{ count: number }> },
  field: string,
  extra: Record<string, unknown> = {},
): Counter => ({
  count: (b) => m.count({ where: { [field]: { lt: b }, ...extra } } as never),
  remove: async (b) =>
    (await m.deleteMany({ where: { [field]: { lt: b }, ...extra } } as never)).count,
});
export const ADAPTERS: Record<string, Counter> = {
  chat_messages: del(prisma.supportChatMessage as never, "createdAt"),
  perf_rollups: del(prisma.perfRollup as never, "bucket"),
  content_delivery_log: del(prisma.contentDeliveryLog as never, "createdAt"), // A38 PRV011
  media_jobs_finished: del(prisma.mediaJob as never, "finishedAt", {
    status: { in: ["done", "failed"] },
  }),
  sharing_grants_expired: del(prisma.dataSharingGrant as never, "expiresAt", {
    status: { in: ["expired", "revoked"] },
  }),
  failed_logins: del(prisma.failedLoginAttempt as never, "attemptedAt"),
  abuse_challenges: del(prisma.abuseChallenge as never, "createdAt"),
  sso_states: del(prisma.ssoState as never, "createdAt"),
  csp_reports: del(prisma.cspReport as never, "createdAt"),
  api_abuse_events: del(prisma.apiAbuseEvent as never, "createdAt"),
  mfa_challenges: del(prisma.mfaChallenge as never, "createdAt"),
  delivered_logout_notices: del(prisma.logoutDelivery as never, "createdAt", {
    status: "delivered",
  }),
  security_alerts_closed: del(prisma.securityAlert as never, "createdAt", { status: "closed" }),
};
export async function setRule(actor: { id: string; role: string }, r: RetRule & { basis: string }) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad =
    retentionRuleProblem(r) ??
    (r.basis.trim().length < 5 ? "State the legal or policy basis for the period." : null);
  if (bad) return fail(400, bad);
  const row = await prisma.retentionRule.upsert({
    where: { recordClass: r.recordClass },
    create: {
      recordClass: r.recordClass,
      retainDays: r.retainDays,
      action: r.action,
      basis: r.basis,
      enabled: r.enabled,
      updatedById: actor.id,
    },
    update: {
      retainDays: r.retainDays,
      action: r.action,
      basis: r.basis,
      enabled: r.enabled,
      updatedById: actor.id,
    },
  });
  await audit(actor.id, "RETENTION_RULE_SET", "RetentionRule", row.id, {
    recordClass: r.recordClass,
    days: r.retainDays,
    action: r.action,
    enabled: r.enabled,
  });
  return row;
}
export const rules = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.retentionRule.findMany({ orderBy: { recordClass: "asc" }, take: 100 })
    : fail(403, "Not allowed.");
export async function placeHold(
  actor: { id: string; role: string },
  h: { recordClass: string; reference: string; reason: string },
) {
  if (![...ADMINS, "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  const bad = holdProblem(h);
  if (bad) return fail(400, bad);
  const row = await prisma.legalHold.create({ data: { ...h, placedById: actor.id } });
  await audit(actor.id, "LEGAL_HOLD_PLACED", "LegalHold", row.id, {
    recordClass: h.recordClass,
    reference: h.reference,
  });
  return row;
}
export async function releaseHold(
  actor: { id: string; role: string },
  id: string,
  now = new Date(),
) {
  if (![...ADMINS, "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.legalHold.updateMany({
    where: { id, releasedAt: null },
    data: { releasedAt: now, releasedById: actor.id },
  });
  if (!r.count) return fail(404, "No such open hold.");
  await audit(actor.id, "LEGAL_HOLD_RELEASED", "LegalHold", id);
  return { released: true };
}
export const holds = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.legalHold.findMany({ orderBy: { placedAt: "desc" }, take: 100 })
    : fail(403, "Not allowed.");
/** dryRun=true counts only. Disabled, "review" and held classes are skipped and reported as such. */
export async function run(
  actor: { id: string; role: string } | null,
  dryRun: boolean,
  now = new Date(),
) {
  if (actor && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const held = heldClasses(
    await prisma.legalHold.findMany({ where: { releasedAt: null }, take: 500 }),
  );
  for (const c of await dprHeldClasses()) held.add(c);
  /* B5: approved DPR-033 retention exceptions also hold a class */ const out: {
    recordClass: string;
    outcome: string;
    count: number;
  }[] = [];
  for (const row of await prisma.retentionRule.findMany({ take: 100 })) {
    const rule: RetRule = {
      recordClass: row.recordClass,
      retainDays: row.retainDays,
      action: row.action,
      enabled: row.enabled,
    };
    if (held.has(row.recordClass)) {
      out.push({ recordClass: row.recordClass, outcome: "held", count: 0 });
      continue;
    }
    if (!dueForAction(rule, held)) {
      out.push({
        recordClass: row.recordClass,
        outcome: row.action === "review" ? "review only" : "disabled",
        count: 0,
      });
      continue;
    }
    const ad = ADAPTERS[row.recordClass];
    if (!ad) {
      out.push({ recordClass: row.recordClass, outcome: "no handler", count: 0 });
      continue;
    }
    const b = cutoff(rule, now);
    const n = dryRun ? await ad.count(b) : await ad.remove(b);
    out.push({
      recordClass: row.recordClass,
      outcome: dryRun ? "would delete" : "deleted",
      count: n,
    });
    if (!dryRun)
      await prisma.retentionRule.update({
        where: { id: row.id },
        data: { lastRunAt: now, lastRunCount: n },
      });
  }
  if (!dryRun)
    await audit(actor?.id ?? null, "RETENTION_RUN", "RetentionRule", "run", { results: out });
  return { dryRun, results: out };
}
let timer: NodeJS.Timeout | null = null;
export const startRetentionSweep = () => {
  if (timer || process.env.RETENTION_SWEEP_ENABLED === "false") return;
  timer = setInterval(() => {
    if (new Date().getUTCHours() === 1) void run(null, false).catch(() => undefined);
  }, 3_600_000);
  timer.unref();
};
export const stopRetentionSweep = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
