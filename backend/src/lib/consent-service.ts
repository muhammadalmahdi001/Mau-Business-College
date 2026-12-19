// A15 (SEC040) — database side of consent management. Rules are in consent-rules.ts.
import { prisma } from "./prisma.js";
import {
  CONSENT_GRANTED,
  CONSENT_WITHDRAWN,
  consentState,
  isGranted,
  type ConsentEvent,
  type ConsentStateRow,
} from "./consent-rules.js";

const ACTIONS = [CONSENT_GRANTED, CONSENT_WITHDRAWN];
const toEvent = (r: { action: string; entityId: string; createdAt: Date }): ConsentEvent => ({
  action: r.action,
  purpose: r.entityId,
  createdAt: r.createdAt,
});

export async function listConsents(userId: string): Promise<ConsentStateRow[]> {
  const rows = await prisma.auditLog.findMany({
    where: { userId, entityType: "Consent", action: { in: ACTIONS } },
    orderBy: { createdAt: "asc" },
    take: 1000,
    select: { action: true, entityId: true, createdAt: true },
  });
  return consentState(rows.map(toEvent));
}

/** Records a change only when it differs from the current answer, so the history is not padded with repeats. */
export async function setConsent(
  userId: string,
  purpose: string,
  granted: boolean,
): Promise<{ changed: boolean; state: ConsentStateRow[] }> {
  const before = await listConsents(userId);
  if (isGranted(before, purpose) === granted && before.find((s) => s.key === purpose)?.explicit)
    return { changed: false, state: before };
  if (isGranted(before, purpose) === granted && !granted) return { changed: false, state: before }; // already off by default
  await prisma.auditLog.create({
    data: {
      userId,
      action: granted ? CONSENT_GRANTED : CONSENT_WITHDRAWN,
      entityType: "Consent",
      entityId: purpose,
      metadata: { purpose },
    },
  });
  return { changed: true, state: await listConsents(userId) };
}

/** User ids who have explicitly withdrawn a purpose — used to leave them out of exports that depend on it. */
export async function withdrawnUserIds(purpose: string): Promise<string[]> {
  const rows = await prisma.auditLog.findMany({
    where: {
      entityType: "Consent",
      entityId: purpose,
      action: { in: ACTIONS },
      userId: { not: null },
    },
    orderBy: { createdAt: "asc" },
    select: { userId: true, action: true, createdAt: true },
    take: 50_000,
  });
  const latest = new Map<string, string>();
  for (const r of rows) if (r.userId) latest.set(r.userId, r.action);
  return [...latest].filter(([, a]) => a === CONSENT_WITHDRAWN).map(([u]) => u);
}
