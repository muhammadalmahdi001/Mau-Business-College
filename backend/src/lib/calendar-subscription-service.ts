// A34 CAL015 — calendar subscriptions: a private link (shown once, stored only as a hash) that Google/Apple/Outlook calendars can subscribe to; optionally limited to deadlines or classes; revocable; each fetch is logged. GET /api/calendar-feed/:token.ics serves it without a login.
import { prisma } from "./prisma.js";
import { feedProblem, hashToken, newFeedToken, scopeFilter, tokenUsable } from "./a34-cal-rules.js";
import { calendarIcs, type CalEvent } from "./a34-trn-rules.js";
import { audit, fail } from "./a34-kit.js";
import { unifiedEvents } from "./learning-calendar-service.js";

export async function createFeed(userId: string, input: { label?: string | null; scope?: string }) {
  const active = await prisma.calendarFeedToken.count({ where: { userId, revokedAt: null } });
  const bad = feedProblem({
    label: input.label ?? null,
    activeTokens: active,
    scope: input.scope ?? "all",
  });
  if (bad) fail(400, bad);
  const token = newFeedToken();
  const row = await prisma.calendarFeedToken.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      label: input.label?.trim() || null,
      scope: input.scope ?? "all",
    },
  });
  await audit(userId, "CALENDAR_FEED_CREATED", "CalendarFeedToken", row.id, { scope: row.scope });
  return {
    id: row.id,
    scope: row.scope,
    label: row.label,
    path: `/api/calendar-feed/${token}.ics`,
    note: "Copy this link now: it is shown only once. Anyone with it can see this calendar until you revoke it.",
  };
}
export const myFeeds = (userId: string) =>
  prisma.calendarFeedToken.findMany({
    where: { userId },
    select: {
      id: true,
      label: true,
      scope: true,
      createdAt: true,
      lastUsedAt: true,
      revokedAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
export async function revokeFeed(userId: string, id: string) {
  const t = await prisma.calendarFeedToken.findUnique({ where: { id } });
  if (!t || t.userId !== userId || t.revokedAt) return fail(404, "Link not found.");
  await prisma.calendarFeedToken.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit(userId, "CALENDAR_FEED_REVOKED", "CalendarFeedToken", id);
  return { revoked: true };
}
/** Public: resolves the token (never the user id) and builds the .ics. */
export async function renderFeed(token: string): Promise<string | null> {
  const row = await prisma.calendarFeedToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!tokenUsable(row)) return null;
  const user = await prisma.user.findUnique({
    where: { id: row!.userId },
    select: { id: true, role: true, isActive: true },
  });
  if (!user || !user.isActive) return null;
  await prisma.calendarFeedToken.update({
    where: { id: row!.id },
    data: { lastUsedAt: new Date() },
  });
  const ev = scopeFilter(
    await unifiedEvents(user.id, user.role, new Date(Date.now() - 7 * 86_400_000), 120),
    row!.scope,
  );
  const cal: CalEvent[] = ev
    .filter((e) => !(e as { cancelled?: boolean }).cancelled)
    .map((e) => ({
      uid: e.uid,
      kind: ([
        "exam",
        "practical",
        "consultation",
        "live_class",
        "handover",
        "assignment",
        "study",
        "reminder",
      ].includes(e.kind)
        ? e.kind
        : "exam") as CalEvent["kind"],
      title: e.title,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      location: e.location,
      detail: e.detail,
    }));
  return calendarIcs(cal, new Date(), "MAU Business College calendar");
}
