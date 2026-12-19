// B12 — DOC-008 expiry, NTF-007 critical alerts, NTF-002 e-mail check, CAR-002 appointments, TKT-015 ticket report,
// RIN-009 assessment evidence, SCR-026 database access, TRO-022 LMS hand-off, DOC-003 scanner status, settings.
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, notify, personMap, nameOf, type Actor } from "./b9-common.js";
import { dispatchNotification } from "./notify.js";
import { smtpConfigFromEnv } from "./smtp-client.js";
import { clamConfigured, clamScan } from "./clamav-adapter.js";
import { JWT_SECRET } from "../middleware/auth.js";
import { AREAS } from "./b9-inspection-service.js";
import { expiryStage, suppress, validCidr, needsStepUp } from "./b12-rules.js";
import { guardState, invalidateGuards } from "./b12-guards.js";

const db = prisma as any;
const DAY = 86400000;
export const ADMIN = ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN"] as const;
export const ASSURE = [...ADMIN, "DEPUTY_PRINCIPAL", "AUDITOR", "QA_OFFICER"] as const;
export const DOCS = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "REGISTRAR",
  "QA_OFFICER",
  "HR_OFFICER",
  "ICT_ADMIN",
] as const;
export const ADVISERS = ["CAREER_OFFICER", "SUPER_ADMIN"] as const;
const byRole = async (roles: string[]) =>
  prisma.user.findMany({
    where: { isActive: true, role: { in: roles as never[] } },
    select: { id: true, email: true, phone: true },
    take: 50,
  });
const day = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------- DOC-008
/** Staff who can be made responsible for a document. The user list itself is closed to these roles, so this gives only id and e-mail. */
export async function staffPeople() {
  const rows = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"] as never[] },
    },
    select: { id: true, email: true, role: true },
    orderBy: { email: "asc" },
    take: 500,
  });
  return rows.map((u) => ({
    id: u.id,
    label: `${u.email} · ${u.role.toLowerCase().replace(/_/g, " ")}`,
  }));
}
export async function documents() {
  const rows = await db.b12DocumentExpiry.findMany({ orderBy: { expiresOn: "asc" }, take: 500 });
  const who = await personMap(rows.map((r: any) => r.ownerUserId));
  return rows.map((r: any) => {
    const left = Math.ceil((+r.expiresOn - Date.now()) / DAY);
    return {
      id: r.id,
      title: r.title,
      kind: r.kind,
      owner: nameOf(who, r.ownerUserId),
      expiresOn: day(r.expiresOn),
      daysLeft: left,
      status: r.renewedById
        ? "renewed"
        : left <= 0
          ? "expired"
          : left <= 60
            ? "due soon"
            : "current",
    };
  });
}
export async function addDocument(
  actor: Actor,
  b: { title: string; kind: string; ownerUserId: string; expiresOn: string },
  allowPast = false,
) {
  if (b.title.trim().length < 3) fail(400, "Give the document a title.");
  if (!b.kind.trim()) fail(400, "Say what kind of document it is.");
  const d = new Date(b.expiresOn);
  if (Number.isNaN(+d)) fail(400, "Enter the expiry date.");
  if (!allowPast && +d < Date.now() - DAY * 3650)
    fail(400, "That expiry date is too far in the past.");
  if (!(await prisma.user.findUnique({ where: { id: b.ownerUserId } })))
    fail(400, "Choose who is responsible.");
  const row = await db.b12DocumentExpiry.create({
    data: {
      title: b.title.trim(),
      kind: b.kind.trim(),
      ownerUserId: b.ownerUserId,
      expiresOn: d,
      createdById: actor.id,
    },
  });
  await audit(actor, "b12.document-added", row.id);
  return { id: row.id };
}
export async function renewDocument(actor: Actor, id: string, expiresOn: string) {
  const old = await db.b12DocumentExpiry.findUnique({ where: { id } });
  if (!old) fail(404, "Document not found.");
  if (old.renewedById) fail(409, "That document was already renewed.");
  if (!(+new Date(expiresOn) > Math.max(Date.now(), +old.expiresOn)))
    fail(400, "The new expiry must be later than today and than the old one.");
  const next = await addDocument(actor, {
    title: old.title,
    kind: old.kind,
    ownerUserId: old.ownerUserId,
    expiresOn,
  });
  const done = await db.b12DocumentExpiry.updateMany({
    where: { id, renewedById: null },
    data: { renewedById: next.id },
  });
  if (!done.count) fail(409, "That document was already renewed.");
  return next;
}
export async function expirySweep() {
  const rows = await db.b12DocumentExpiry.findMany({
    where: { renewedById: null, expiresOn: { lte: new Date(Date.now() + 60 * DAY) } },
    take: 2000,
  });
  let sent = 0;
  for (const r of rows) {
    const left = Math.ceil((+r.expiresOn - Date.now()) / DAY),
      stage = expiryStage(left);
    if (stage === null || stage >= r.noticeStage) continue;
    // one winner per stage, however many sweeps run at once
    if (
      !(
        await db.b12DocumentExpiry.updateMany({
          where: { id: r.id, noticeStage: r.noticeStage },
          data: { noticeStage: stage },
        })
      ).count
    )
      continue;
    const extra = stage <= 7 ? (await byRole(["REGISTRAR"])).map((u) => u.id) : [];
    await notify(
      [r.ownerUserId, ...extra],
      stage === 0 ? `Expired: ${r.title}` : `Renewal due: ${r.title}`,
      stage === 0
        ? `${r.kind} expired on ${day(r.expiresOn)}. Renew it now.`
        : `${r.kind} expires on ${day(r.expiresOn)} (${left} days).`,
    );
    sent++;
  }
  return { sent };
}

// ---------------------------------------------------------------- NTF-007
/** Critical alerts go straight to the responders: no preference, quiet-hour or digest setting is consulted. */
const inflight = new Set<string>();
export async function raiseCritical(
  kind: string,
  title: string,
  detail: string,
  roles = ["SUPER_ADMIN", "ICT_ADMIN"],
) {
  const key = `${kind}|${detail}`;
  if (inflight.has(key)) return null; // the same event arriving again while the first is still being delivered
  inflight.add(key);
  try {
    const recent = await db.b12CriticalAlert.findFirst({
      where: {
        kind,
        detail,
        acknowledgedAt: null,
        createdAt: { gt: new Date(Date.now() - 3600000) },
      },
    });
    if (recent) return recent;
    const row = await db.b12CriticalAlert.create({ data: { kind, title, detail, deliveries: [] } }); // stored before anything is sent, so a slow or failing channel cannot lose it
    const deliveries: { to: string; channel: string; sent: boolean; reason?: string }[] = [];
    const people = await byRole(roles);
    await notify(
      people.map((p) => p.id),
      `CRITICAL: ${title}`,
      detail,
    );
    for (const p of people) {
      deliveries.push({ to: p.email, channel: "in_app", sent: true });
      deliveries.push({
        to: p.email,
        channel: "email",
        ...(await dispatchNotification({
          channel: "email",
          to: p.email,
          title: `CRITICAL: ${title}`,
          body: detail,
        })),
      });
      if (p.phone)
        deliveries.push({
          to: p.email,
          channel: "sms",
          ...(await dispatchNotification({
            channel: "sms",
            to: p.phone,
            title: "CRITICAL",
            body: title,
          })),
        });
    }
    return await db.b12CriticalAlert.update({ where: { id: row.id }, data: { deliveries } });
  } finally {
    inflight.delete(key);
  }
}
export const alerts = async () =>
  db.b12CriticalAlert.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
export async function acknowledge(actor: Actor, id: string) {
  const n = await db.b12CriticalAlert.updateMany({
    where: { id, acknowledgedAt: null },
    data: { acknowledgedAt: new Date(), acknowledgedBy: actor.id },
  });
  if (!n.count)
    fail(
      (await db.b12CriticalAlert.findUnique({ where: { id } })) ? 409 : 404,
      "That alert is not waiting for acknowledgement.",
    );
  await audit(actor, "b12.alert-acknowledged", id);
  return { ok: true };
}
export async function escalateAlerts(minutes = 15) {
  const rows = await db.b12CriticalAlert.findMany({
    where: {
      acknowledgedAt: null,
      escalatedAt: null,
      createdAt: { lte: new Date(Date.now() - minutes * 60000) },
    },
  });
  for (const a of rows) {
    if (
      !(
        await db.b12CriticalAlert.updateMany({
          where: { id: a.id, escalatedAt: null },
          data: { escalatedAt: new Date() },
        })
      ).count
    )
      continue;
    for (const p of await byRole(["PRINCIPAL"])) {
      await notify([p.id], `Unanswered critical alert: ${a.title}`, a.detail);
      await dispatchNotification({
        channel: "email",
        to: p.email,
        title: `Unanswered critical alert: ${a.title}`,
        body: a.detail,
      });
    }
  }
  return { escalated: rows.length };
}

// ---------------------------------------------------------------- NTF-002 / DOC-003
export async function emailStatus() {
  const c = smtpConfigFromEnv();
  return { configured: !!c, host: c?.host ?? null, port: c?.port ?? null, from: c?.from ?? null };
}
export async function emailTest(actor: Actor) {
  const me = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  const r = await dispatchNotification({
    channel: "email",
    to: me.email,
    title: "Test message from the LMS",
    body: `E-mail delivery check, reference ${randomUUID().slice(0, 8)}.`,
  });
  await audit(actor, "b12.email-test", actor.id, { sent: r.sent, reason: r.reason });
  return { to: me.email, ...r };
}
export async function scannerStatus() {
  return { configured: clamConfigured() };
}
export async function scannerTest(actor: Actor) {
  if (!clamConfigured()) fail(409, "No virus scanner is configured (CLAMAV_HOST).");
  // the industry-standard harmless test string, assembled so that this source file is not itself flagged
  const eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
  const bad = await clamScan(Buffer.from(eicar)),
    good = await clamScan(Buffer.from("An ordinary clean document."));
  const passed = bad.verdict === "infected" && good.verdict === "clean";
  await audit(actor, "b12.scanner-test", actor.id, { passed, signature: bad.signature });
  return { passed, testFile: bad.verdict, signature: bad.signature, cleanFile: good.verdict };
}

// ---------------------------------------------------------------- CAR-002
export async function slots(actor: Actor) {
  const staff = (ADVISERS as readonly string[]).includes(actor.role);
  if (!staff && actor.role !== "STUDENT")
    fail(403, "Career appointments are for students and the careers office.");
  const all = await db.b12CareerSlot.findMany({
    where: staff
      ? {}
      : {
          OR: [
            { startsAt: { gt: new Date() }, cancelled: false },
            {
              id: {
                in: (
                  await db.b12CareerBooking.findMany({
                    where: { studentId: actor.id },
                    select: { slotId: true },
                  })
                ).map((b: any) => b.slotId),
              },
            },
          ],
        },
    orderBy: { startsAt: "asc" },
    take: 300,
  });
  const books = await db.b12CareerBooking.findMany({
    where: { slotId: { in: all.map((s: any) => s.id) } },
    orderBy: { createdAt: "asc" },
  });
  const who = await personMap([
    ...all.map((s: any) => s.adviserId),
    ...books.map((b: any) => b.studentId),
  ]);
  return all.map((s: any) => {
    const live = books.find((b: any) => b.slotId === s.id && b.status !== "cancelled");
    const mine = books.filter((b: any) => b.slotId === s.id && b.studentId === actor.id).at(-1);
    const show = staff ? live : mine;
    return {
      id: s.id,
      adviser: nameOf(who, s.adviserId),
      startsAt: s.startsAt,
      minutes: s.minutes,
      location: s.location,
      cancelled: s.cancelled,
      taken: !!live,
      booking: show
        ? {
            id: show.id,
            status: show.status,
            topic: show.topic,
            outcome: show.outcome,
            student: staff ? nameOf(who, show.studentId) : undefined,
          }
        : null,
    };
  });
}
export async function addSlot(
  actor: Actor,
  b: { startsAt: string; minutes: number; location: string },
) {
  const t = new Date(b.startsAt);
  if (!(+t > Date.now())) fail(400, "Choose a time in the future.");
  if (!(b.minutes >= 10 && b.minutes <= 120)) fail(400, "An appointment lasts 10 to 120 minutes.");
  if (b.location.trim().length < 3) fail(400, "Say where to meet.");
  const near = await db.b12CareerSlot.findMany({
    where: {
      adviserId: actor.id,
      cancelled: false,
      startsAt: { gt: new Date(+t - 2 * 3600000), lt: new Date(+t + 2 * 3600000) },
    },
  });
  if (
    near.some(
      (s: any) => +s.startsAt < +t + b.minutes * 60000 && +t < +s.startsAt + s.minutes * 60000,
    )
  )
    fail(409, "That overlaps another of your appointments.");
  return db.b12CareerSlot.create({
    data: { adviserId: actor.id, startsAt: t, minutes: b.minutes, location: b.location.trim() },
  });
}
export async function book(actor: Actor, slotId: string, topic: string) {
  const s = await db.b12CareerSlot.findUnique({ where: { id: slotId } });
  if (!s) fail(404, "That time does not exist.");
  if (s.cancelled || s.startsAt <= new Date()) fail(409, "That time is no longer open.");
  if (topic.trim().length < 5) fail(400, "Say what you would like to discuss.");
  const mine = await db.b12CareerBooking.findMany({
    where: { studentId: actor.id, status: "booked" },
  });
  if (
    (await db.b12CareerSlot.count({
      where: { id: { in: mine.map((m: any) => m.slotId) }, startsAt: { gt: new Date() } },
    })) >= 2
  )
    fail(409, "You already hold two upcoming appointments.");
  const row = await db.b12CareerBooking
    .create({ data: { slotId, studentId: actor.id, topic: topic.trim() } })
    .catch((e: any) =>
      e?.code === "P2002" ? fail(409, "Someone else just took that time.") : Promise.reject(e),
    );
  await notify(
    [actor.id, s.adviserId],
    "Career appointment booked",
    `${s.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC, ${s.location}.`,
  );
  return { id: row.id };
}
export async function cancelBooking(actor: Actor, id: string) {
  const b = await db.b12CareerBooking.findUnique({ where: { id } });
  if (!b || (b.studentId !== actor.id && !(ADVISERS as readonly string[]).includes(actor.role)))
    fail(404, "Appointment not found.");
  if (b.status !== "booked") fail(409, `That appointment is already ${b.status}.`);
  const s = await db.b12CareerSlot.findUniqueOrThrow({ where: { id: b.slotId } });
  if (s.startsAt <= new Date()) fail(409, "That appointment has already started.");
  await db.b12CareerBooking.update({ where: { id }, data: { status: "cancelled" } });
  await notify(
    [b.studentId, s.adviserId],
    "Career appointment cancelled",
    s.startsAt.toISOString(),
  );
  return { ok: true };
}
export async function recordOutcome(
  actor: Actor,
  id: string,
  status: "attended" | "no_show",
  outcome: string,
) {
  const b = await db.b12CareerBooking.findUnique({ where: { id } });
  if (!b) fail(404, "Appointment not found.");
  const s = await db.b12CareerSlot.findUniqueOrThrow({ where: { id: b.slotId } });
  if (b.status !== "booked") fail(409, `That appointment is already ${b.status}.`);
  if (s.startsAt > new Date()) fail(409, "Record the outcome after the appointment has started.");
  if (status === "attended" && outcome.trim().length < 10)
    fail(400, "Summarise what was agreed (10+ characters).");
  await db.b12CareerBooking.update({ where: { id }, data: { status, outcome: outcome.trim() } });
  await audit(actor, "b12.career-outcome", id, { status });
  return { ok: true };
}

// ---------------------------------------------------------------- TKT-015
export async function ticketReport(actor: Actor, days: number) {
  if (![...ASSURE, "COUNSELLOR", "REGISTRAR"].includes(actor.role as never))
    fail(403, "Not available to your role.");
  const n = Math.min(Math.max(Math.trunc(days) || 90, 1), 365);
  const rows = await prisma.helpdeskTicket.findMany({
    where: { createdAt: { gt: new Date(Date.now() - n * DAY) } },
    select: { category: true, priority: true, status: true },
    take: 20000,
  });
  const tally = (k: "category" | "priority" | "status") =>
    suppress(
      rows.reduce((m: Record<string, number>, r: any) => {
        const v = String(r[k] ?? "none");
        m[v] = (m[v] ?? 0) + 1;
        return m;
      }, {}),
    );
  await audit(actor, "b12.ticket-report", actor.id, { days: n });
  return {
    days: n,
    total: rows.length < 5 ? null : rows.length,
    minimumGroup: 5,
    byCategory: tally("category"),
    byPriority: tally("priority"),
    byStatus: tally("status"),
  };
}

// ---------------------------------------------------------------- RIN-009
export async function assessmentEvidence(actor: Actor) {
  if (actor.role === "REGULATORY_INSPECTOR") {
    const today = new Date(day(new Date()));
    const scopes = await prisma.b9InspectionScope.findMany({
      where: {
        inspectorId: actor.id,
        status: "active",
        startsOn: { lte: new Date() },
        endsOn: { gte: today },
      },
    });
    const s = scopes.find((x) => (x.areas as string[]).includes("assessment_process"));
    await prisma.b9InspectionAccess.create({
      data: {
        scopeId: s?.id ?? null,
        userId: actor.id,
        action: s ? "viewed_assessment_evidence" : "refused",
        target: "assessment_process",
      },
    });
    if (!s) fail(403, "You have no current access to assessment process evidence.");
  } else if (![...ASSURE, "REGISTRAR", "EXAMINATION_OFFICER"].includes(actor.role as never))
    fail(403, "Not available to your role.");
  const assessments = await prisma.assessment.findMany({
    where: { isDraft: false },
    select: { id: true, type: true, requiresHumanModeration: true },
    take: 5000,
  });
  const ids = assessments.map((a) => a.id);
  const [subs, graded, versions, approved, appeals, decided] = await Promise.all([
    prisma.submission.count({ where: { assessmentId: { in: ids } } }),
    prisma.submission.count({ where: { assessmentId: { in: ids }, gradedAt: { not: null } } }),
    prisma.examPaperVersion.count({ where: { assessmentId: { in: ids } } }),
    prisma.examPaperVersion.count({
      where: { assessmentId: { in: ids }, approvedAt: { not: null } },
    }),
    prisma.appeal.count({ where: { type: { in: ["grade", "examination"] } } }),
    prisma.appeal.count({ where: { type: { in: ["grade", "examination"] }, status: "decided" } }),
  ]);
  const byType = assessments.reduce((m: Record<string, number>, a) => {
    m[String(a.type)] = (m[String(a.type)] ?? 0) + 1;
    return m;
  }, {});
  return {
    generatedAt: new Date(),
    areaLabel: AREAS.find((a) => a.id === "assessment_process")!.label,
    lines: [
      { measure: "Published assessments", value: assessments.length },
      {
        measure: "Requiring human moderation",
        value: assessments.filter((a) => a.requiresHumanModeration).length,
      },
      ...Object.entries(byType).map(([t, v]) => ({
        measure: `Assessments of type ${t.toLowerCase()}`,
        value: v,
      })),
      { measure: "Hand-ins received", value: subs },
      { measure: "Hand-ins marked", value: graded },
      { measure: "Paper versions held", value: versions },
      { measure: "Paper versions independently approved", value: approved },
      { measure: "Grade and examination appeals", value: appeals },
      { measure: "Appeals decided", value: decided },
    ],
  };
}

// ---------------------------------------------------------------- SCR-026
export async function databaseAccess() {
  const roles = await prisma.$queryRaw<
    {
      rolname: string;
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolcanlogin: boolean;
    }[]
  >`
    select rolname::text as rolname, rolsuper, rolcreatedb, rolcreaterole, rolcanlogin from pg_roles
    where rolname like 'mau\_%' or rolname = current_user order by rolname`;
  const [me] = await prisma.$queryRaw<{ name: string; super: boolean; ddl: boolean }[]>`
    select current_user::text as name, r.rolsuper as super, has_schema_privilege(current_user, 'public', 'CREATE') as ddl
    from pg_roles r where r.rolname = current_user`;
  const [ro] = await prisma.$queryRaw<{ sees_users: boolean | null; writes: boolean | null }[]>`
    select case when exists (select 1 from pg_roles where rolname = 'mau_readonly') then has_table_privilege('mau_readonly', '"User"', 'SELECT') end as sees_users,
           case when exists (select 1 from pg_roles where rolname = 'mau_readonly') then has_table_privilege('mau_readonly', '"Course"', 'INSERT') end as writes`;
  const findings = [
    ...(me.super ? ["The application connects as a database superuser."] : []),
    ...(me.ddl ? ["The application account can create database objects."] : []),
    ...(ro.sees_users ? ["The read-only account can read sign-in records."] : []),
    ...(ro.writes ? ["The read-only account can write."] : []),
  ];
  return {
    connectedAs: me.name,
    restricted: !findings.length,
    findings,
    roles: roles.map((r) => ({
      name: r.rolname,
      superuser: r.rolsuper,
      createDb: r.rolcreatedb,
      createRole: r.rolcreaterole,
      canSignIn: r.rolcanlogin,
    })),
  };
}

// ---------------------------------------------------------------- TRO-022
const setting = async (key: string) =>
  (await prisma.systemSetting.findUnique({ where: { key } }))?.value as any;
const put = (key: string, value: unknown, by: string) =>
  db.systemSetting.upsert({
    where: { key },
    create: { key, value, updatedById: by },
    update: { value, updatedById: by },
  });
const handoffSecret = () => process.env.LMS_HANDOFF_SECRET?.trim() || `${JWT_SECRET}:lms-handoff`;
export async function lmsLink() {
  const v = await setting("b12.lms");
  return { configured: !!v?.url, url: v?.url ?? null };
}
export async function setLmsLink(actor: Actor, url: string) {
  let u: URL | null = null;
  try {
    u = new URL(url);
  } catch {
    /* below */
  }
  if (
    !u ||
    !(
      u.protocol === "https:" ||
      (u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))
    ) ||
    u.username
  )
    fail(400, "Enter the https address of the LMS.");
  await put("b12.lms", { url: u.href }, actor.id);
  await audit(actor, "b12.lms-link", actor.id, { url: u.href });
  return { url: u.href };
}
export async function handoff(actor: Actor) {
  const l = await lmsLink();
  if (!l.configured) fail(409, "The LMS address has not been set yet.");
  const me = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  const ticket = jwt.sign({ email: me.email, role: me.role, jti: randomUUID() }, handoffSecret(), {
    algorithm: "HS256",
    audience: "lms-handoff",
    issuer: "main-portal",
    subject: me.id,
    expiresIn: 60,
  });
  await audit(actor, "b12.lms-handoff", actor.id);
  const u = new URL(l.url!);
  u.hash = `handoff=${ticket}`; // the fragment is not sent to servers or written to their logs
  return { url: u.href, expiresInSeconds: 60 };
}
/** The LMS side of the contract: checks the ticket and spends it. */
export async function redeemHandoff(ticket: string) {
  let p: any;
  try {
    p = jwt.verify(ticket, handoffSecret(), {
      algorithms: ["HS256"],
      audience: "lms-handoff",
      issuer: "main-portal",
    });
  } catch {
    fail(401, "That hand-off link is not valid or has expired.");
  }
  const first = await db.systemSetting
    .create({
      data: { key: `b12.handoff.${p.jti}`, value: { at: Date.now() }, updatedById: p.sub },
    })
    .then(() => true)
    .catch(() => false);
  if (!first) fail(409, "That hand-off link has already been used.");
  const u = await prisma.user.findUnique({ where: { id: p.sub } });
  if (!u?.isActive) fail(401, "That account is not active.");
  return { userId: u.id, email: u.email, role: u.role };
}

// ---------------------------------------------------------------- IAM-007 / IAM-016 / policy
export async function contextRules() {
  return db.b12ContextRule.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
}
export async function addContextRule(
  actor: Actor,
  b: {
    name: string;
    pathPrefix: string;
    roles: string[];
    allowCidr: string;
    fromHour: number;
    toHour: number;
  },
  ip: string,
) {
  if (b.name.trim().length < 3) fail(400, "Name the rule.");
  if (!/^\/[a-z0-9\-/]+$/.test(b.pathPrefix) || b.pathPrefix.startsWith("/auth"))
    fail(400, "The area must be a path such as /finance. Sign-in cannot be restricted here.");
  if (b.allowCidr && !b.allowCidr.split(",").every((c) => validCidr(c.trim())))
    fail(400, "Networks look like 10.0.0.0/8, separated by commas.");
  if (!b.allowCidr && b.fromHour === 0 && b.toHour === 24)
    fail(400, "Limit the rule by network, by hours, or both.");
  const row = await db.b12ContextRule.create({
    data: { ...b, name: b.name.trim(), createdById: actor.id },
  });
  invalidateGuards();
  await audit(actor, "b12.context-rule-added", row.id, { ...b, ip });
  return row;
}
export async function toggleContextRule(actor: Actor, id: string, active: boolean) {
  await db.b12ContextRule
    .update({ where: { id }, data: { active } })
    .catch(() => fail(404, "Rule not found."));
  invalidateGuards();
  await audit(actor, "b12.context-rule-toggled", id, { active });
  return { ok: true };
}
export async function denials() {
  return db.rolePermission.findMany({
    where: { isGranted: false },
    orderBy: [{ roleName: "asc" }],
    take: 500,
  });
}
export async function setDenial(
  actor: Actor,
  roleName: string,
  permission: string,
  denied: boolean,
) {
  const m = /^([A-Z][A-Z0-9_]{1,40})\.(READ|CREATE|UPDATE|DELETE)$/.exec(permission);
  if (!m) fail(400, "Permissions are written RESOURCE.ACTION, for example LEDGER.READ.");
  if (roleName === "SUPER_ADMIN" || roleName === actor.role)
    fail(403, "You cannot deny your own role or the super administrator.");
  const where = { roleName_resourceType_action: { roleName, resourceType: m[1], action: m[2] } };
  if (denied)
    await db.rolePermission.upsert({
      where,
      create: { roleName, resourceType: m[1], action: m[2], isGranted: false },
      update: { isGranted: false },
    });
  else
    await db.rolePermission.deleteMany({
      where: { roleName, resourceType: m[1], action: m[2], isGranted: false },
    });
  invalidateGuards();
  await audit(actor, "b12.permission", actor.id, { roleName, permission, denied });
  return { ok: true };
}
export async function policy() {
  const g = await guardState();
  return {
    export: g.exp,
    stepUp: g.step,
    stepUpExamples: ["POST /registry-b12/permissions", "PATCH /users/:id/role"].filter((x) =>
      needsStepUp(x.split(" ")[0], x.split(" ")[1].replace(":id", "x")),
    ),
  };
}
export async function setPolicy(
  actor: Actor,
  b: { maxRows: number; dropColumns: string[]; requireForAll: boolean },
) {
  if (!(Number.isInteger(b.maxRows) && b.maxRows >= 1 && b.maxRows <= 50000))
    fail(400, "The row limit is between 1 and 50,000.");
  await put(
    "b12.export",
    { maxRows: b.maxRows, dropColumns: b.dropColumns.map((c) => c.trim()).filter(Boolean) },
    actor.id,
  );
  await put("b12.stepUp", { requireForAll: b.requireForAll }, actor.id);
  invalidateGuards();
  await audit(actor, "b12.policy", actor.id, b);
  return { ok: true };
}
