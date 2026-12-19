// B6 ICT-012: domains the college depends on, a real TLS handshake against each, and the history of what was seen.
import tls from "node:tls";
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, clean } from "./b6-util.js";
import * as R from "./b6-tls-rules.js";

export const ICT_WORK = ["ICT_ADMIN", "SUPER_ADMIN"] as const;
export const ICT_READ = [
  ...ICT_WORK,
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "AUDITOR",
] as const;
const read = (a: Actor) =>
  may(ICT_READ, a, "The domain desk is for ICT staff, senior staff and auditors.");
const work = (a: Actor) => may(ICT_WORK, a, "Only ICT staff change the domain list.");

/** The real probe. `insecure` still completes the handshake so we can describe a bad certificate rather than just fail. */
export function probe(host: string, port: number, timeoutMs = 8000): Promise<R.Seen> {
  return new Promise((resolve) => {
    const done = (s: R.Seen) => resolve(s);
    const sock = tls.connect(
      { host, port, servername: host, rejectUnauthorized: false, timeout: timeoutMs },
      () => {
        const c = sock.getPeerCertificate(false);
        const proto = sock.getProtocol();
        const alt = String(c.subjectaltname ?? "")
          .split(",")
          .map((x) => x.trim())
          .filter((x) => x.startsWith("DNS:"))
          .map((x) => x.slice(4));
        const subj = (c.subject as any)?.CN ?? null;
        const iss = (c.issuer as any)?.CN ?? (c.issuer as any)?.O ?? null;
        const s: R.Seen = {
          ok: true,
          protocol: proto,
          issuer: iss,
          subject: subj,
          validFrom: c.valid_from ? new Date(c.valid_from) : null,
          validTo: c.valid_to ? new Date(c.valid_to) : null,
          altNames: alt,
          selfSigned:
            !!c.issuer && !!c.subject && JSON.stringify(c.issuer) === JSON.stringify(c.subject),
          authorized: sock.authorized,
          error: null,
        };
        sock.end();
        done(s);
      },
    );
    sock.on("timeout", () => {
      sock.destroy();
      done({
        ok: false,
        protocol: null,
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        altNames: [],
        selfSigned: false,
        authorized: false,
        error: `No answer from ${host}:${port} within ${timeoutMs / 1000} seconds.`,
      });
    });
    sock.on("error", (e) =>
      done({
        ok: false,
        protocol: null,
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        altNames: [],
        selfSigned: false,
        authorized: false,
        error: `Could not connect to ${host}:${port}: ${e.message}`,
      }),
    );
  });
}
export async function board(actor: Actor) {
  read(actor);
  const now = new Date();
  const ds = await prisma.b6Domain.findMany({ orderBy: { host: "asc" } });
  const checks = await prisma.b6TlsCheck.findMany({
    where: { domainId: { in: ds.map((d) => d.id) } },
    orderBy: { checkedAt: "desc" },
    take: 600,
  });
  const who = await people(ds.map((d) => d.ownerId));
  const items = ds.map((d) => {
    const mine = checks.filter((c) => c.domainId === d.id);
    const last = mine[0] ?? null;
    const ev = last
      ? R.evaluate(
          d.host,
          {
            ok: last.ok,
            protocol: last.protocol,
            issuer: last.issuer,
            subject: last.subject,
            validFrom: last.validFrom,
            validTo: last.validTo,
            altNames: last.subject ? [last.subject] : [],
            selfSigned: false,
            authorized: last.ok,
            error: last.error,
          },
          d.warnDays,
          now,
        )
      : null;
    return {
      id: d.id,
      host: d.host,
      port: d.port,
      purpose: d.purpose,
      active: d.active,
      warnDays: d.warnDays,
      owner: nameOf(who, d.ownerId),
      last: last
        ? {
            at: last.checkedAt,
            ok: last.ok,
            protocol: last.protocol,
            issuer: last.issuer,
            validTo: last.validTo,
            daysLeft: last.validTo ? R.daysLeft(last.validTo, now) : null,
            hostMatches: last.hostMatches,
            error: last.error,
            stale: R.stale(last.checkedAt, now),
          }
        : null,
      level: last
        ? last.ok
          ? last.daysLeft != null && last.daysLeft < 0
            ? "fail"
            : last.hostMatches === false
              ? "fail"
              : last.daysLeft != null && last.daysLeft <= d.warnDays
                ? "warn"
                : "ok"
          : "fail"
        : "unchecked",
      history: mine.slice(0, 8).map((c) => ({ at: c.checkedAt, ok: c.ok, daysLeft: c.daysLeft })),
      note: ev?.findings[0]?.text ?? null,
    };
  });
  return {
    items,
    canWork: ICT_WORK.includes(actor.role as never),
    tally: {
      total: ds.length,
      failing: items.filter((i) => i.level === "fail").length,
      warning: items.filter((i) => i.level === "warn").length,
      unchecked: items.filter((i) => i.level === "unchecked").length,
      stale: items.filter((i) => i.last?.stale).length,
    },
  };
}
export async function addDomain(
  actor: Actor,
  i: { host: string; port?: number; purpose: string; warnDays?: number },
) {
  work(actor);
  const host = i.host.trim().toLowerCase();
  const port = i.port ?? 443;
  const bad = R.hostProblem(host, port);
  if (bad) fail(400, bad);
  if (clean(i.purpose).length < 8)
    fail(400, "Say what the domain is used for (8 characters or more).");
  const warn = i.warnDays ?? 30;
  if (warn < 7 || warn > 90) fail(400, "Warn between 7 and 90 days before expiry.");
  if (await prisma.b6Domain.findUnique({ where: { host } }))
    fail(409, "That domain is already listed.");
  const d = await prisma.b6Domain.create({
    data: { host, port, purpose: clean(i.purpose), warnDays: warn, ownerId: actor.id },
  });
  await audit(actor, "DOMAIN_ADDED", "B6Domain", d.id, { host });
  return { id: d.id };
}
export async function removeDomain(actor: Actor, id: string, reason: string) {
  work(actor);
  const d = await prisma.b6Domain.findUnique({ where: { id } });
  if (!d) fail(404, "That domain does not exist.");
  if (clean(reason).length < 10)
    fail(400, "Say why it is no longer monitored (10 characters or more).");
  await prisma.b6Domain.update({ where: { id }, data: { active: false } });
  await audit(actor, "DOMAIN_RETIRED", "B6Domain", id, { host: d.host, reason: clean(reason) });
  return { ok: true };
}
/** Runs the handshake now. `seen` lets tests and the daily job pass a result in instead of using the network. */
export async function checkOne(actor: Actor | null, id: string, seen?: R.Seen) {
  const d = await prisma.b6Domain.findUnique({ where: { id } });
  if (!d) fail(404, "That domain does not exist.");
  if (!d.active) fail(409, "That domain is no longer monitored.");
  const now = new Date();
  const s = seen ?? (await probe(d.host, d.port));
  const ev = R.evaluate(d.host, s, d.warnDays, now);
  const row = await prisma.b6TlsCheck.create({
    data: {
      domainId: id,
      ok: s.ok && ev.level !== "fail",
      protocol: s.protocol,
      issuer: s.issuer,
      subject: s.subject,
      validFrom: s.validFrom,
      validTo: s.validTo,
      daysLeft: ev.daysLeft,
      hostMatches: ev.hostMatches,
      error: s.ok
        ? ev.level === "fail"
          ? ev.findings
              .filter((x) => x.level === "fail")
              .map((x) => x.text)
              .join(" ")
          : null
        : s.error,
    },
  });
  if (ev.level !== "ok") {
    const to = await prisma.user.findMany({
      where: { role: { in: [...ICT_WORK] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      [...to.map((u) => u.id), d.ownerId],
      `${ev.level === "fail" ? "Problem" : "Warning"}: ${d.host}`,
      ev.findings.map((x) => x.text).join(" "),
    );
  }
  if (actor)
    await audit(actor, "DOMAIN_CHECKED", "B6Domain", id, { host: d.host, level: ev.level });
  return { checkId: row.id, level: ev.level, findings: ev.findings, daysLeft: ev.daysLeft };
}
export async function checkAll(actor: Actor) {
  work(actor);
  const ds = await prisma.b6Domain.findMany({ where: { active: true } });
  const out: { host: string; level: string }[] = [];
  for (const d of ds) {
    const r = await checkOne(null, d.id);
    out.push({ host: d.host, level: r.level });
  }
  await audit(actor, "DOMAIN_CHECK_ALL", "B6Domain", actor.id, { count: out.length });
  return { checked: out.length, results: out };
}
