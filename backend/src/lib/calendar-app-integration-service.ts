// A45 INTG022 — calendar integration: a learner or trainer connects Google, Outlook or Apple calendar by subscribing to a private feed of their own timetable and deadlines; the service creates the feed, gives step-by-step links for the chosen app, lists connections and revokes them, so no calendar password is ever shared.
import { prisma } from "./prisma.js";
import { calendarLinks, feedUrlFor, CAL_PROVIDERS } from "./a45-intg-rules.js";
import { createFeed, revokeFeed } from "./calendar-subscription-service.js";
import { fail, audit, env, mustViewIntg, type Actor } from "./a45-intg-kit.js";

const base = () => env("PUBLIC_API_URL") || env("API_BASE_URL") || "";
export async function connect(actor: Actor, provider: string, scope = "all") {
  if (!(CAL_PROVIDERS as readonly string[]).includes(provider))
    fail(400, `Choose one of ${CAL_PROVIDERS.join(", ")}.`);
  if (!["all", "timetable", "deadlines", "exams"].includes(scope))
    fail(400, "Scope must be all, timetable, deadlines or exams.");
  if (!base())
    fail(503, "The calendar feed address is not configured on this server. Set PUBLIC_API_URL.");
  const mine = await prisma.a45IntgCalendarLink.count({
    where: { userId: actor.id, revokedAt: null },
  });
  if (mine >= 5) fail(409, "You already have 5 connected calendars. Remove one first.");
  const feed = (await createFeed(actor.id, { label: `${provider} calendar`, scope })) as {
    id: string;
    path?: string;
  };
  if (!feed.path) return fail(500, "Could not create the feed.");
  const url = feedUrlFor(base(), feed.path);
  const row = await prisma.a45IntgCalendarLink.create({
    data: { userId: actor.id, provider, feedId: feed.id, scope },
  });
  await audit(actor.id, "intg.calendar.connect", "A45IntgCalendarLink", row.id, {
    provider,
    scope,
  });
  return { id: row.id, ...calendarLinks(provider, url) };
}
export async function mine(actor: Actor) {
  return prisma.a45IntgCalendarLink.findMany({
    where: { userId: actor.id, revokedAt: null },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
}
export async function disconnect(actor: Actor, id: string) {
  const l = await prisma.a45IntgCalendarLink.findUnique({ where: { id } });
  if (!l || l.userId !== actor.id || l.revokedAt) return fail(404, "Connection not found.");
  await revokeFeed(actor.id, l.feedId).catch(() => undefined);
  await prisma.a45IntgCalendarLink.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit(actor.id, "intg.calendar.disconnect", "A45IntgCalendarLink", id, {});
  return { disconnected: true };
}
export async function usage(actor: Actor) {
  mustViewIntg(actor);
  const g = await prisma.a45IntgCalendarLink.groupBy({
    by: ["provider"],
    where: { revokedAt: null },
    _count: { _all: true },
  });
  return {
    feedBaseConfigured: !!base(),
    providers: g.map((x) => ({ provider: x.provider, connections: x._count._all })),
  };
}
export const providers = () => CAL_PROVIDERS;
