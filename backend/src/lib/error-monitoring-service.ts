// A44 DEV016 — error monitoring: server errors are scrubbed of tokens and e-mail addresses, grouped by fingerprint, counted, reopened when a resolved error returns, and can be forwarded to an external hook (webhook URL in ERROR_HOOK_URL).
import { prisma } from "./prisma.js";
import { fingerprint, scrubError, errorStatusNext, isRegression } from "./a44-dev-rules.js";
import {
  fail,
  audit,
  notify,
  mustBeDev,
  activeUsersWithRole,
  bounded,
  type Actor,
} from "./a44-kit.js";

export async function capture(err: unknown, route?: string) {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    const message = scrubError(e.message);
    const stack = e.stack ? scrubError(e.stack) : null;
    const fp = fingerprint(e.message, e.stack);
    const had = await prisma.a44ErrorEvent.findUnique({ where: { fingerprint: fp } });
    if (!had) {
      await prisma.a44ErrorEvent.create({
        data: { fingerprint: fp, message, route: route ?? null, stack },
      });
      await forward({ fingerprint: fp, message, route, first: true });
    } else {
      await prisma.a44ErrorEvent.update({
        where: { fingerprint: fp },
        data: {
          count: { increment: 1 },
          lastSeen: new Date(),
          ...(isRegression(had.status) ? { status: "open" } : {}),
        },
      });
      if (isRegression(had.status)) {
        await forward({ fingerprint: fp, message, route, regression: true });
        for (const u of await activeUsersWithRole("ICT_ADMIN", 3))
          await notify(u, "A resolved error came back", message.slice(0, 120));
      }
    }
    return fp;
  } catch {
    return null;
  }
}
async function forward(payload: Record<string, unknown>) {
  const url = process.env.ERROR_HOOK_URL;
  if (!url || !/^https:\/\//.test(url)) return false;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "measur-lms", ...payload }),
      signal: AbortSignal.timeout(3000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
/** Express error middleware: report, then pass the error on unchanged. */
export const expressHook =
  () =>
  (
    err: unknown,
    req: { method?: string; path?: string },
    _res: unknown,
    next: (e?: unknown) => void,
  ) => {
    void capture(err, `${req.method ?? ""} ${req.path ?? ""}`.trim());
    next(err);
  };
export async function list(actor: Actor, status = "open", limit = 50) {
  mustBeDev(actor);
  return prisma.a44ErrorEvent.findMany({
    where: { status },
    orderBy: { lastSeen: "desc" },
    take: bounded(limit, 50, 1, 200),
    select: {
      id: true,
      fingerprint: true,
      message: true,
      route: true,
      count: true,
      status: true,
      firstSeen: true,
      lastSeen: true,
    },
  });
}
export async function detail(actor: Actor, id: string) {
  mustBeDev(actor);
  const e = await prisma.a44ErrorEvent.findUnique({ where: { id } });
  return e ?? fail(404, "Error group not found.");
}
export async function setStatus(actor: Actor, id: string, to: "open" | "resolved" | "ignored") {
  mustBeDev(actor);
  const e = await prisma.a44ErrorEvent.findUnique({ where: { id } });
  if (!e) return fail(404, "Error group not found.");
  if (!errorStatusNext(e.status, to)) fail(409, `A ${e.status} error can't become ${to}.`);
  await audit(actor.id, "dev.error.status", "A44ErrorEvent", id, { to });
  return prisma.a44ErrorEvent.update({ where: { id }, data: { status: to } });
}
export async function stats(actor: Actor) {
  mustBeDev(actor);
  const day = new Date(Date.now() - 86_400_000);
  const [open, resolved, ignored, recent] = await Promise.all([
    prisma.a44ErrorEvent.count({ where: { status: "open" } }),
    prisma.a44ErrorEvent.count({ where: { status: "resolved" } }),
    prisma.a44ErrorEvent.count({ where: { status: "ignored" } }),
    prisma.a44ErrorEvent.count({ where: { lastSeen: { gt: day } } }),
  ]);
  return { open, resolved, ignored, activeLast24h: recent };
}
