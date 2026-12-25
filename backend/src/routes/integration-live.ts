// MAU Live Class <-> main portal integration.
//
// Mounted at /api/sync/live (inside sync-contract.ts). Two parts:
//
// 1. The portal contract the Live Class service calls (header X-Portal-Key = LIVE_CLASS_PORTAL_KEY):
//      POST /auth               check a person's portal password
//      GET  /sync               people, cohorts, trainer assignments, timetable
//      POST /timetable-update   signed change records written back from the Live Class
// 2. An OpenID Connect provider (authorization-code + PKCE) so people already signed in to the
//    portal can open the Live Class without typing a password again:
//      GET  /oidc/.well-known/openid-configuration, GET /oidc/jwks.json
//      POST /oidc/authorize (portal session)  POST /oidc/token  GET /oidc/userinfo
//
// Nothing here simulates success: when the environment is not configured the endpoints answer 503.
import express, { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { requireAuth, JWT_SECRET, type AuthedRequest } from "../middleware/auth.js";
import { lockoutStatus, throttlePolicy } from "../lib/login-throttle.js";
import {
  authorizeProblem,
  cohortId,
  liveRole,
  liveClassOidcRedirectUris,
  liveClassSsoStartUrl,
  parseAttendancePassback,
  parseGradePassback,
  pkceChallenge,
  redirectWith,
  safeEqual,
  verifyChangeSignature,
  type LiveRole,
} from "../lib/live-class-contract.js";

export const integrationLiveRouter = Router();

// ---------------------------------------------------------------------------------------------
// configuration (all from the environment; nothing is hard-coded or seeded)
// ---------------------------------------------------------------------------------------------
const env = (k: string) => (process.env[k] ?? "").trim();
const liveUrl = () => env("LIVE_CLASS_URL").replace(/\/+$/, "");
const portalKey = () => env("LIVE_CLASS_PORTAL_KEY");
const apiPublicUrl = () => env("PORTAL_API_PUBLIC_URL").replace(/\/+$/, "");
const frontendUrl = () => env("FRONTEND_ORIGIN").replace(/\/+$/, "");
const issuer = () => `${apiPublicUrl()}/api/sync/live/oidc`;
const client = () => ({
  id: env("LIVE_CLASS_OIDC_CLIENT_ID") || "mau-live-class",
  secret: env("LIVE_CLASS_OIDC_CLIENT_SECRET"),
  redirectUris: liveClassOidcRedirectUris(
    liveUrl(),
    env("LIVE_CLASS_OIDC_EXTRA_REDIRECTS").split(",").map((s) => s.trim()).filter(Boolean),
  ),
});
const oidcReady = () =>
  Boolean(
    liveUrl() &&
      apiPublicUrl() &&
      frontendUrl() &&
      client().secret.length >= 24 &&
      portalKey().length >= 24 &&
      (process.env.NODE_ENV !== "production" || env("OIDC_SIGNING_KEY_B64").length > 0),
  );

const notConfigured = (res: Response) =>
  res.status(503).json({ message: "Live Class integration is not configured on this server." });

// Signing key for id_tokens. Production sets OIDC_SIGNING_KEY_B64 (base64 of a PKCS#8 RSA PEM) so
// the key survives restarts; without it a key is generated for this process only.
let signing: { kid: string; priv: KeyObject; pub: KeyObject } | null = null;
function signingKey() {
  if (signing) return signing;
  const b64 = env("OIDC_SIGNING_KEY_B64");
  let priv: KeyObject;
  if (b64) priv = createPrivateKey(Buffer.from(b64, "base64").toString("utf8"));
  else {
    if (process.env.NODE_ENV === "production")
      console.warn("OIDC_SIGNING_KEY_B64 is not set: using a process-local key (id_tokens will not verify after a restart).");
    priv = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  }
  const pub = createPublicKey(priv);
  const kid = createHash("sha256").update(pub.export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);
  signing = { kid, priv, pub };
  return signing;
}
// short-lived artefacts are signed with keys derived from JWT_SECRET so no extra secret is needed
const derive = (purpose: string) => createHmac("sha256", JWT_SECRET).update(`live-class:${purpose}`).digest("hex");

// ---------------------------------------------------------------------------------------------
// who is who in the Live Class
// ---------------------------------------------------------------------------------------------
type Person = { externalId: string; name: string; role: LiveRole; email: string; userId: string };

type UserWithProfiles = {
  id: string;
  email: string;
  role: string;
  student: { id: string; studentNumber: string; fullName: string } | null;
  trainer: { id: string; staffNumber: string | null; fullName: string } | null;
  staff: { staffNumber: string | null; fullName: string } | null;
};

export function personOf(u: UserWithProfiles): Person | null {
  const role = liveRole(u.role);
  if (!role) return null;
  if (role === "student") {
    if (!u.student) return null;
    return { externalId: u.student.studentNumber, name: u.student.fullName, role, email: u.email, userId: u.id };
  }
  if (role === "trainer") {
    if (!u.trainer) return null;
    return {
      externalId: u.trainer.staffNumber || `TR-${u.trainer.id}`,
      name: u.trainer.fullName,
      role,
      email: u.email,
      userId: u.id,
    };
  }
  return {
    externalId: u.staff?.staffNumber || u.email,
    name: u.staff?.fullName || u.email,
    role,
    email: u.email,
    userId: u.id,
  };
}

const profileInclude = {
  student: { select: { id: true, studentNumber: true, fullName: true } },
  trainer: { select: { id: true, staffNumber: true, fullName: true } },
  staff: { select: { staffNumber: true, fullName: true } },
} as const;

/** Find a user from whatever a person types on the Live Class login page. */
async function findByLoginId(ident: string) {
  const i = ident.trim();
  if (!i || i.length > 120) return null;
  const student = await prisma.student.findFirst({
    where: { OR: [{ studentNumber: i }, { admissionNumber: i }] },
    select: { userId: true },
  });
  const trainer = student ? null : await prisma.trainer.findFirst({ where: { staffNumber: i }, select: { userId: true } });
  const staff = student || trainer ? null : await prisma.staffProfile.findFirst({ where: { staffNumber: i }, select: { userId: true } });
  const userId = student?.userId ?? trainer?.userId ?? staff?.userId;
  return prisma.user.findFirst({
    where: userId ? { id: userId } : { email: { equals: i, mode: "insensitive" } },
    include: profileInclude,
  });
}

// ---------------------------------------------------------------------------------------------
// machine authentication
// ---------------------------------------------------------------------------------------------
function requirePortalKey(req: Request, res: Response, next: express.NextFunction) {
  const key = portalKey();
  if (key.length < 24) return notConfigured(res);
  const got = req.header("x-portal-key") ?? "";
  if (!safeEqual(got, key)) return res.status(401).json({ error: "bad_key" });
  next();
}

// ---------------------------------------------------------------------------------------------
// 1. contract: POST /auth
// ---------------------------------------------------------------------------------------------
integrationLiveRouter.post("/auth", requirePortalKey, async (req, res) => {
  const b = (req.body ?? {}) as { externalId?: unknown; password?: unknown };
  if (typeof b.externalId !== "string" || typeof b.password !== "string" || !b.password || b.password.length > 256)
    return res.status(400).json({ error: "invalid_request" });
  const ident = b.externalId.trim();

  const user = await findByLoginId(ident);
  const policy = throttlePolicy();
  const now = new Date();
  const windowStart = new Date(now.getTime() - policy.windowMinutes * 60_000);
  const since = user?.lastLoginAt && user.lastLoginAt > windowStart ? user.lastLoginAt : windowStart;
  const fails = await prisma.failedLoginAttempt.findMany({
    where: { email: { equals: ident, mode: "insensitive" }, attemptedAt: { gt: since }, reason: { not: "locked" } },
    select: { attemptedAt: true },
    take: policy.maxFailures + 50,
  });
  const lock = lockoutStatus(fails.map((f: { attemptedAt: Date }) => f.attemptedAt), now, policy.maxFailures, policy.windowMinutes);
  if (lock.locked) {
    await prisma.failedLoginAttempt.create({ data: { email: ident, ipAddress: req.ip, reason: "locked" } });
    res.setHeader("Retry-After", String(lock.retryAfterSeconds));
    return res.status(429).json({ error: "locked", retryAfterSeconds: lock.retryAfterSeconds });
  }

  const person = user && user.isActive ? personOf(user) : null;
  // one bcrypt comparison either way so response time does not reveal which ids exist
  const hash = user?.passwordHash ?? "$2a$10$CwTycUXWue0Thq9StjUM0uJ8.NfN1nq5mBmd3m3J7m7qQh3kQz5eK";
  const ok = await bcrypt.compare(b.password, hash);
  if (!user || !person || !ok) {
    await prisma.failedLoginAttempt.create({
      data: { email: ident, ipAddress: req.ip, reason: !user ? "no_such_user" : !ok ? "wrong_password" : "no_live_class_role" },
    });
    return res.status(401).json({ error: "invalid" });
  }
  // A password alone must not bypass a second factor or a forced password change: those people
  // use "Sign in with the main portal" (which runs the portal's own sign-in).
  if (user.mfaEnabled || user.mustChangePassword)
    return res.status(401).json({ error: "use_portal_sign_in" });

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await prisma.auditLog.create({
    data: { userId: user.id, action: "LIVE_CLASS_PASSWORD_AUTH", entityType: "User", entityId: user.id, metadata: { role: person.role } },
  });
  res.json({ externalId: person.externalId, name: person.name, role: person.role });
});

// ---------------------------------------------------------------------------------------------
// 1. contract: GET /sync
// ---------------------------------------------------------------------------------------------
integrationLiveRouter.get("/sync", requirePortalKey, async (_req, res) => {
  const now = Date.now();
  const enrollments = await prisma.enrollment.findMany({
    where: { status: "in_progress", student: { academicStatus: "ACTIVE", user: { isActive: true } } },
    select: {
      semester: true,
      unit: { select: { id: true, code: true, programme: { select: { slug: true } } } },
      student: { select: { user: { include: profileInclude } } },
    },
  });

  const people = new Map<string, Person>(); // by portal user id
  const cohorts: Record<string, { course: string; unit: string; members: string[] }> = {};
  const latestByUnit = new Map<string, { semester: string; cohort: string }>();
  for (const e of enrollments) {
    const p = personOf(e.student.user as UserWithProfiles);
    if (!p) continue;
    people.set(p.userId, p);
    const id = cohortId(e.unit.code, e.semester);
    const c = (cohorts[id] ??= { course: e.unit.programme.slug, unit: e.unit.code, members: [] });
    if (!c.members.includes(p.externalId)) c.members.push(p.externalId);
    const cur = latestByUnit.get(e.unit.id);
    if (!cur || e.semester > cur.semester) latestByUnit.set(e.unit.id, { semester: e.semester, cohort: id });
  }

  // trainers who teach a unit that has a cohort
  const courses = await prisma.course.findMany({
    where: { unitId: { in: [...latestByUnit.keys()] }, trainerId: { not: null }, trainer: { user: { isActive: true } } },
    select: { unitId: true, trainer: { select: { user: { include: profileInclude } } } },
  });
  const trainerAssignments: { externalId: string; cohortId: string }[] = [];
  for (const c of courses) {
    const p = c.trainer ? personOf(c.trainer.user as UserWithProfiles) : null;
    const cohort = latestByUnit.get(c.unitId)?.cohort;
    if (!p || !cohort) continue;
    people.set(p.userId, p);
    if (!trainerAssignments.some((a) => a.externalId === p.externalId && a.cohortId === cohort))
      trainerAssignments.push({ externalId: p.externalId, cohortId: cohort });
  }

  // administrators and oversight roles can sign in directly as read-only auditors
  const staff = await prisma.user.findMany({
    where: {
      isActive: true,
      role: {
        in: [
          "SUPER_ADMIN",
          "ICT_ADMIN",
          "QA_OFFICER",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "DEPARTMENT_HEAD",
          "PROGRAMME_COORDINATOR",
        ],
      },
    },
    include: profileInclude,
  });
  for (const u of staff) {
    const p = personOf(u as UserWithProfiles);
    if (p) people.set(p.userId, p);
  }

  // timetable: scheduled portal live sessions in the next 60 days (and the last day)
  const sessions = await prisma.liveClassSession.findMany({
    where: {
      status: "SCHEDULED",
      scheduledAt: { gte: new Date(now - 86_400_000), lte: new Date(now + 60 * 86_400_000) },
      course: { unitId: { in: [...latestByUnit.keys()] } },
    },
    select: { id: true, title: true, scheduledAt: true, durationMinutes: true, hostUserId: true, course: { select: { unitId: true } } },
  });
  const timetable = sessions.flatMap((s: { id: string; title: string; scheduledAt: Date; durationMinutes: number; hostUserId: string; course: { unitId: string } }) => {
    const lead = people.get(s.hostUserId);
    const cohort = latestByUnit.get(s.course.unitId)?.cohort;
    if (!lead || !cohort) return [];
    const startAt = s.scheduledAt.getTime();
    return [{ ref: `LCS-${s.id}`, cohortId: cohort, title: s.title, startAt, endAt: startAt + s.durationMinutes * 60_000, leadExternalId: lead.externalId }];
  });

  const ids = new Set<string>();
  const users = [...people.values()].filter((p) => (ids.has(p.externalId) ? false : (ids.add(p.externalId), true)));
  res.json({
    version: Math.floor(now / 1000),
    users: users.map((p) => ({ externalId: p.externalId, name: p.name, role: p.role, active: true })),
    cohorts,
    trainerAssignments,
    timetable,
  });
});

// ---------------------------------------------------------------------------------------------
// 1. contract: POST /timetable-update  (signed over the canonical JSON)
// ---------------------------------------------------------------------------------------------
integrationLiveRouter.post("/timetable-update", requirePortalKey, async (req, res) => {
  // The Live Class signs JSON.stringify(change); the body has been parsed by the app-wide JSON parser (which only
  // strips control characters), and parse -> stringify reproduces the same bytes for these plain objects.
  const raw = JSON.stringify(req.body ?? {});
  const v = verifyChangeSignature(portalKey(), req.header("x-timestamp"), raw, req.header("x-signature"));
  if (!v.ok) return res.status(401).json({ error: v.reason });
  const changeId = (req.header("x-change-id") ?? "").slice(0, 100);
  if (!changeId) return res.status(400).json({ error: "missing_change_id" });
  let change: { type?: string; ref?: string | null; status?: string; start?: number; end?: number };
  try {
    change = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: "bad_json" });
  }
  // idempotent: a retried delivery of the same change is acknowledged, not applied twice
  const first = await prisma.systemSetting
    .create({ data: { key: `live.change.${changeId}`, value: { at: Date.now() } } })
    .then(() => true)
    .catch(() => false);
  if (!first) return res.json({ ok: true, duplicate: true });

  let applied: string | null = null;
  const m = /^LCS-(.+)$/.exec(change.ref ?? "");
  if (m) {
    const session = await prisma.liveClassSession.findUnique({ where: { id: m[1] }, select: { id: true, status: true } });
    const type = (change.type ?? "").toLowerCase();
    if (session && session.status === "SCHEDULED") {
      if (type.includes("cancel")) {
        await prisma.liveClassSession.update({ where: { id: session.id }, data: { status: "CANCELLED" } });
        applied = "cancelled";
      } else if (type.includes("resched") && typeof change.start === "number" && change.start > Date.now() - 86_400_000) {
        await prisma.liveClassSession.update({ where: { id: session.id }, data: { scheduledAt: new Date(change.start) } });
        applied = "rescheduled";
      }
    }
  }
  await prisma.auditLog.create({
    data: {
      action: "LIVE_CLASS_TIMETABLE_UPDATE",
      entityType: "LiveClassSession",
      entityId: m?.[1] ?? changeId,
      metadata: { changeId, type: change.type ?? null, ref: change.ref ?? null, applied } as object,
    },
  });
  res.json({ ok: true, applied });
});

async function membersForCohorts(codes: string[]): Promise<Map<string, Set<string>>> {
  const wanted = new Set(codes);
  const members = new Map(codes.map((code) => [code, new Set<string>()]));
  if (!wanted.size) return members;

  const enrollments = await prisma.enrollment.findMany({
    where: {
      status: "in_progress",
      student: { academicStatus: "ACTIVE", user: { isActive: true } },
    },
    select: {
      semester: true,
      unit: { select: { code: true } },
      student: { select: { studentNumber: true } },
    },
  });
  for (const enrollment of enrollments) {
    const code = cohortId(enrollment.unit.code, enrollment.semester);
    if (wanted.has(code)) members.get(code)?.add(enrollment.student.studentNumber);
  }

  const customRows = await prisma.systemSetting.findMany({
    where: { key: { startsWith: "live.cohort." } },
  });
  for (const row of customRows) {
    const raw = row.value;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const config = raw as Record<string, unknown>;
    if (typeof config.code !== "string" || !wanted.has(config.code) || typeof config.unitId !== "string") continue;
    const studentIds = Array.isArray(config.studentIds)
      ? config.studentIds.filter((id): id is string => typeof id === "string")
      : [];
    const students = await prisma.student.findMany({
      where: {
        academicStatus: "ACTIVE",
        user: { isActive: true },
        ...(studentIds.length
          ? { id: { in: studentIds } }
          : { enrollments: { some: { unitId: config.unitId, status: "in_progress" } } }),
      },
      select: { studentNumber: true },
      take: 500,
    });
    for (const student of students) members.get(config.code)?.add(student.studentNumber);
  }
  return members;
}

async function trainerCohorts(trainerId: string): Promise<Set<string>> {
  const courses = await prisma.course.findMany({
    where: { trainerId },
    select: { unitId: true },
  });
  const unitIds = [...new Set(courses.map((course) => course.unitId).filter((id): id is string => !!id))];
  const result = new Set<string>();
  if (unitIds.length) {
    const enrollments = await prisma.enrollment.findMany({
      where: {
        unitId: { in: unitIds },
        status: "in_progress",
        student: { academicStatus: "ACTIVE", user: { isActive: true } },
      },
      select: { unitId: true, semester: true, unit: { select: { code: true } } },
    });
    const latest = new Map<string, { semester: string; code: string }>();
    for (const enrollment of enrollments) {
      const current = latest.get(enrollment.unitId);
      if (!current || enrollment.semester > current.semester)
        latest.set(enrollment.unitId, { semester: enrollment.semester, code: enrollment.unit.code });
    }
    for (const row of latest.values()) result.add(cohortId(row.code, row.semester));
  }

  const customRows = await prisma.systemSetting.findMany({
    where: { key: { startsWith: "live.cohort." } },
  });
  for (const row of customRows) {
    const raw = row.value;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const config = raw as Record<string, unknown>;
    if (config.trainerId === trainerId && typeof config.code === "string") result.add(config.code);
  }
  return result;
}

async function passbackSignatureValid(req: Request, res: Response, eventId: string): Promise<boolean> {
  const body = JSON.stringify(req.body ?? {});
  const verified = verifyChangeSignature(
    portalKey(),
    req.header("x-timestamp"),
    body,
    req.header("x-signature"),
  );
  if (!verified.ok) {
    res.status(401).json({ error: verified.reason });
    return false;
  }
  if (req.header("x-change-id") !== eventId) {
    res.status(400).json({ error: "event_id_mismatch" });
    return false;
  }
  return true;
}

async function storePassback(
  res: Response,
  data: { eventId: string; type: string; checksum: string },
  payload: unknown,
) {
  const existing = await prisma.liveClassPassbackBatch.findUnique({ where: { eventId: data.eventId } });
  if (existing) {
    if (existing.kind !== data.type || existing.checksum !== data.checksum)
      return res.status(409).json({ error: "event_id_conflict" });
    return res.json({ ok: true, duplicate: true, eventId: data.eventId });
  }

  try {
    await prisma.liveClassPassbackBatch.create({
      data: {
        eventId: data.eventId,
        kind: data.type,
        checksum: data.checksum,
        payload: JSON.parse(JSON.stringify(payload)),
      },
    });
  } catch (error) {
    const raced = await prisma.liveClassPassbackBatch.findUnique({ where: { eventId: data.eventId } });
    if (!raced) throw error;
    if (raced.kind !== data.type || raced.checksum !== data.checksum)
      return res.status(409).json({ error: "event_id_conflict" });
    return res.json({ ok: true, duplicate: true, eventId: data.eventId });
  }
  await prisma.auditLog.create({
    data: {
      action: "LIVE_CLASS_PASSBACK_RECEIVED",
      entityType: "LiveClassPassbackBatch",
      entityId: data.eventId,
      metadata: { kind: data.type, checksum: data.checksum },
    },
  });
  return res.json({ ok: true, duplicate: false, eventId: data.eventId });
}

integrationLiveRouter.post("/results", requirePortalKey, async (req, res) => {
  const parsed = parseGradePassback(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.reason });
  if (!(await passbackSignatureValid(req, res, parsed.data.eventId))) return;
  const memberships = await membersForCohorts([parsed.data.cohortId]);
  const cohortMembers = memberships.get(parsed.data.cohortId);
  if (!cohortMembers || parsed.data.items.some((item) => !cohortMembers.has(item.externalId)))
    return res.status(422).json({ error: "student_not_in_cohort" });
  return storePassback(res, parsed.data, req.body);
});

integrationLiveRouter.post("/attendance-batch", requirePortalKey, async (req, res) => {
  const parsed = parseAttendancePassback(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.reason });
  if (!(await passbackSignatureValid(req, res, parsed.data.eventId))) return;
  const memberships = await membersForCohorts([...new Set(parsed.data.items.map((item) => item.cohortId))]);
  if (
    parsed.data.items.some(
      (item) => !memberships.get(item.cohortId)?.has(item.studentId),
    )
  )
    return res.status(422).json({ error: "student_not_in_cohort" });
  return storePassback(res, parsed.data, req.body);
});

integrationLiveRouter.get("/results", requireAuth, async (req: AuthedRequest, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: profileInclude });
  const person = user && user.isActive ? personOf(user as UserWithProfiles) : null;
  if (!person) return res.status(403).json({ message: "This account does not have Live Class access." });
  const visibleCohorts =
    person.role === "trainer"
      ? user?.trainer
        ? await trainerCohorts(user.trainer.id)
        : new Set<string>()
      : null;
  const batches = await prisma.liveClassPassbackBatch.findMany({
    orderBy: { receivedAt: "desc" },
    take: 100,
  });
  const grades: {
    cohortId: string;
    studentExternalId: string;
    quizPct: number | null;
    attendancePct: number | null;
    counted: number;
    receivedAt: string;
  }[] = [];
  const attendance: {
    cohortId: string;
    studentExternalId: string;
    classTitle: string;
    status: string;
    attendedMin: number;
    receivedAt: string;
  }[] = [];
  const seenGrades = new Set<string>();
  const seenAttendance = new Set<string>();

  for (const batch of batches) {
    if (batch.kind === "grades") {
      const parsed = parseGradePassback(batch.payload, false);
      if (!parsed.ok) continue;
      if (visibleCohorts && !visibleCohorts.has(parsed.data.cohortId)) continue;
      for (const item of parsed.data.items) {
        if (person.role === "student" && item.externalId !== person.externalId) continue;
        const key = `${parsed.data.cohortId}:${item.externalId}`;
        if (seenGrades.has(key)) continue;
        seenGrades.add(key);
        grades.push({
          cohortId: parsed.data.cohortId,
          studentExternalId: item.externalId,
          quizPct: item.quizPct,
          attendancePct: item.attendancePct,
          counted: item.counted,
          receivedAt: batch.receivedAt.toISOString(),
        });
      }
    } else if (batch.kind === "attendance") {
      const parsed = parseAttendancePassback(batch.payload, false);
      if (!parsed.ok) continue;
      for (const item of parsed.data.items) {
        if (person.role === "student" && item.studentId !== person.externalId) continue;
        if (visibleCohorts && !visibleCohorts.has(item.cohortId)) continue;
        if (seenAttendance.has(item.attendanceId)) continue;
        seenAttendance.add(item.attendanceId);
        attendance.push({
          cohortId: item.cohortId,
          studentExternalId: item.studentId,
          classTitle: item.classRef.startsWith("LCS-") ? "Portal live class" : "Live Class meeting",
          status: item.status.toLowerCase(),
          attendedMin: item.attendedMin,
          receivedAt: batch.receivedAt.toISOString(),
        });
      }
    }
    if (grades.length >= 200 && attendance.length >= 200) break;
  }

  const externalIds = [...new Set([...grades, ...attendance].map((row) => row.studentExternalId))];
  const students = await prisma.student.findMany({
    where: { studentNumber: { in: externalIds } },
    select: { studentNumber: true, fullName: true },
  });
  const names = new Map(students.map((student) => [student.studentNumber, student.fullName]));
  const label = (externalId: string) => names.get(externalId) ?? "Student record unavailable";
  const cohortIds = [...new Set([...grades, ...attendance].map((row) => row.cohortId))];
  const cohortLabels = new Map<string, string>();
  if (cohortIds.length) {
    const enrollments = await prisma.enrollment.findMany({
      where: { status: { in: ["in_progress", "completed"] } },
      select: { semester: true, unit: { select: { code: true, title: true } } },
    });
    for (const enrollment of enrollments) {
      const id = cohortId(enrollment.unit.code, enrollment.semester);
      if (cohortIds.includes(id))
        cohortLabels.set(id, `${enrollment.unit.title} · ${enrollment.semester}`);
    }
    const customRows = await prisma.systemSetting.findMany({
      where: { key: { startsWith: "live.cohort." } },
    });
    for (const row of customRows) {
      const raw = row.value;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const config = raw as Record<string, unknown>;
      if (
        typeof config.code === "string" &&
        typeof config.name === "string" &&
        cohortIds.includes(config.code)
      )
        cohortLabels.set(config.code, config.name);
    }
  }
  const courseGroup = (id: string) => cohortLabels.get(id) ?? "Live Class group";
  res.setHeader("Cache-Control", "no-store");
  res.json({
    grades: grades
      .slice(0, 200)
      .map((row) => ({ ...row, cohortLabel: courseGroup(row.cohortId), studentName: label(row.studentExternalId) })),
    attendance: attendance
      .slice(0, 200)
      .map((row) => ({ ...row, cohortLabel: courseGroup(row.cohortId), studentName: label(row.studentExternalId) })),
  });
});

// ---------------------------------------------------------------------------------------------
// who can see the launch link in the portal
// ---------------------------------------------------------------------------------------------
integrationLiveRouter.get("/config", requireAuth, async (req: AuthedRequest, res) => {
  res.setHeader("Cache-Control", "no-store");
  const role = liveRole(req.user!.role);
  const base = liveUrl();
  let status = "ready";
  let liveClassSsoEnabled = false;
  if (!role) status = "role_not_enabled";
  else if (!oidcReady()) status = "portal_sso_not_configured";
  else {
    try {
      const check = await fetch(`${base}/api/v1/auth/oidc/config`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!check.ok) status = "live_class_unavailable";
      else {
        const config = (await check.json()) as { enabled?: unknown };
        liveClassSsoEnabled = config.enabled === true;
        if (!liveClassSsoEnabled) status = "live_class_sso_not_configured";
      }
    } catch {
      status = "live_class_unavailable";
    }
  }
  const enabled = role !== null && oidcReady() && liveClassSsoEnabled;
  res.json({
    enabled,
    role,
    status,
    message:
      status === "ready"
        ? null
        : status === "role_not_enabled"
          ? "This account does not have Live Class access."
          : status === "portal_sso_not_configured"
            ? "The portal Live Class SSO settings are incomplete."
            : status === "live_class_sso_not_configured"
              ? "Live Class SSO is not configured on the Live Class service."
              : "The Live Class service could not be reached. Try again later.",
    launchUrl: enabled ? liveClassSsoStartUrl(base) : null,
    directUrl: base || null,
  });
});

// ---------------------------------------------------------------------------------------------
// 2. OpenID Connect provider
// ---------------------------------------------------------------------------------------------
integrationLiveRouter.get("/oidc/.well-known/openid-configuration", (_req, res) => {
  if (!oidcReady()) return notConfigured(res);
  const front = frontendUrl();
  res.json({
    issuer: issuer(),
    // the browser step happens on a portal page (it needs the person's portal session)
    authorization_endpoint: `${front}/oidc/authorize.html`,
    token_endpoint: `${issuer()}/token`,
    userinfo_endpoint: `${issuer()}/userinfo`,
    jwks_uri: `${issuer()}/jwks.json`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    scopes_supported: ["openid", "profile", "email"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    claims_supported: ["sub", "name", "email", "role", "preferred_username"],
  });
});

integrationLiveRouter.get("/oidc/jwks.json", (_req, res) => {
  if (!oidcReady()) return notConfigured(res);
  const { kid, pub } = signingKey();
  res.json({ keys: [{ ...pub.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" }] });
});

// Called by the portal page /oidc/authorize with the person's portal session. Returns where to send
// the browser next: back to the Live Class with a one-time code (or an OAuth error).
integrationLiveRouter.post("/oidc/authorize", requireAuth, express.json({ limit: "8kb" }), async (req: AuthedRequest, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!oidcReady()) return notConfigured(res);
  const p = (req.body ?? {}) as Record<string, string | undefined>;
  const bad = authorizeProblem(p, client());
  if (bad?.fatal) return res.status(400).json({ error: bad.error, message: bad.description });
  const back = (params: Record<string, string | undefined>) => ({ redirectTo: redirectWith(p.redirect_uri!, { ...params, state: p.state, iss: issuer() }) });
  if (bad) return res.json(back({ error: bad.error, error_description: bad.description }));

  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: profileInclude });
  const person = user && user.isActive ? personOf(user) : null;
  if (!user || !person)
    return res.json(back({ error: "access_denied", error_description: "This account has no Live Class access." }));

  const jti = randomUUID();
  const code = jwt.sign(
    { sub: user.id, cid: p.client_id, ru: p.redirect_uri, cc: p.code_challenge, nonce: p.nonce, scope: p.scope },
    derive("code"),
    { algorithm: "HS256", expiresIn: 60, jwtid: jti, issuer: issuer(), audience: "live-class-code" },
  );
  await prisma.auditLog.create({
    data: { userId: user.id, action: "LIVE_CLASS_SSO_AUTHORIZE", entityType: "User", entityId: user.id, metadata: { role: person.role } },
  });
  res.json(back({ code }));
});

const form = express.urlencoded({ extended: false, limit: "20kb" });

integrationLiveRouter.post("/oidc/token", form, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!oidcReady()) return notConfigured(res);
  const c = client();
  const b = (req.body ?? {}) as Record<string, string | undefined>;
  let id = b.client_id;
  let secret = b.client_secret;
  const basic = req.header("authorization");
  if (basic?.startsWith("Basic ")) {
    const [i, ...s] = Buffer.from(basic.slice(6), "base64").toString("utf8").split(":");
    id = decodeURIComponent(i);
    secret = decodeURIComponent(s.join(":"));
  }
  if (!id || !secret || id !== c.id || !safeEqual(secret, c.secret))
    return res.status(401).json({ error: "invalid_client" });
  if (b.grant_type !== "authorization_code" || !b.code || !b.code_verifier)
    return res.status(400).json({ error: "invalid_request" });

  let claims: jwt.JwtPayload & { cid?: string; ru?: string; cc?: string; nonce?: string; scope?: string };
  try {
    claims = jwt.verify(b.code, derive("code"), { algorithms: ["HS256"], issuer: issuer(), audience: "live-class-code" }) as typeof claims;
  } catch {
    return res.status(400).json({ error: "invalid_grant" });
  }
  if (claims.cid !== c.id || claims.ru !== b.redirect_uri || !claims.cc || pkceChallenge(b.code_verifier) !== claims.cc)
    return res.status(400).json({ error: "invalid_grant" });
  // a code works once
  const first = await prisma.systemSetting
    .create({ data: { key: `oidc.code.${claims.jti}`, value: { at: Date.now() } } })
    .then(() => true)
    .catch(() => false);
  if (!first) return res.status(400).json({ error: "invalid_grant" });
  void prisma.systemSetting
    .deleteMany({ where: { key: { startsWith: "oidc.code." }, updatedAt: { lt: new Date(Date.now() - 86_400_000) } } })
    .catch(() => undefined);

  const user = await prisma.user.findUnique({ where: { id: String(claims.sub) }, include: profileInclude });
  const person = user && user.isActive ? personOf(user) : null;
  if (!user || !person) return res.status(400).json({ error: "invalid_grant" });

  const { kid, priv } = signingKey();
  const idToken = jwt.sign(
    { name: person.name, email: user.email, role: person.role, preferred_username: person.externalId, ...(claims.nonce ? { nonce: claims.nonce } : {}) },
    priv,
    { algorithm: "RS256", keyid: kid, issuer: issuer(), audience: c.id, subject: person.externalId, expiresIn: 300 },
  );
  const accessToken = jwt.sign({ cid: c.id }, derive("access"), {
    algorithm: "HS256",
    expiresIn: 300,
    subject: user.id,
    issuer: issuer(),
    audience: "live-class-userinfo",
  });
  res.json({ access_token: accessToken, token_type: "Bearer", expires_in: 300, id_token: idToken, scope: claims.scope ?? "openid" });
});

integrationLiveRouter.get("/oidc/userinfo", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!oidcReady()) return notConfigured(res);
  const h = req.header("authorization");
  if (!h?.startsWith("Bearer ")) return res.status(401).json({ error: "invalid_token" });
  let sub: string;
  try {
    sub = String((jwt.verify(h.slice(7), derive("access"), { algorithms: ["HS256"], issuer: issuer(), audience: "live-class-userinfo" }) as jwt.JwtPayload).sub);
  } catch {
    return res.status(401).json({ error: "invalid_token" });
  }
  const user = await prisma.user.findUnique({ where: { id: sub }, include: profileInclude });
  const person = user && user.isActive ? personOf(user) : null;
  if (!user || !person) return res.status(401).json({ error: "invalid_token" });
  // `sub` is the Live Class external id (the portal's student / staff number)
  res.json({ sub: person.externalId, name: person.name, email: user.email, role: person.role, preferred_username: person.externalId });
});
