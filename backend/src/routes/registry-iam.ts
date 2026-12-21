// A36 IAM — mounted at /api/registry-iam. Thin wrappers: each endpoint calls one IAM service (services own permission checks). The few public endpoints (e-mail link, MFA second step) are plain handlers: the link or challenge is the credential.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, sendError } from "./a33-route-kit.js";
import {
  requestVerification,
  confirmEmail,
  verificationStatus,
  setRequireVerified,
  unverifiedCount,
} from "../lib/email-verification-service.js";
import {
  requestPhoneCode,
  confirmPhoneCode,
  phoneStatus,
} from "../lib/phone-verification-service.js";
import {
  beginSetup,
  confirmSetup,
  completeSignIn,
  disableMfa,
  mfaStatus,
  regenerateRecovery,
} from "../lib/mfa-totp-service.js";
import {
  setEnforcement,
  enforcementStatus,
  withoutMfa,
  remindMissing,
  beginForcedSetup,
  finishForcedSetup,
} from "../lib/admin-mfa-enforcement-service.js";
import { sessionLimit, setSessionLimit, usageSummary } from "../lib/concurrent-session-service.js";
import {
  mySessions,
  endSession,
  endOthers,
  adminEndAll,
} from "../lib/session-revocation-service.js";
import {
  markTemporary,
  extend as extendTemp,
  makePermanent,
  listTemporary,
} from "../lib/temp-account-service.js";
import {
  getSettings as noticeSettings,
  saveSettings as saveNoticeSettings,
  sendTest,
} from "../lib/login-notification-service.js";
import { currentPolicy, savePolicy, resetPolicy } from "../lib/password-policy-config-service.js";
import { archiveAccount, restoreAccount, listArchived } from "../lib/account-archive-service.js";
import {
  scan as scanDuplicates,
  checkNew,
  dismissPair,
  confirmPair,
} from "../lib/duplicate-account-service.js";
import {
  grant as grantDelegation,
  revoke as revokeDelegation,
  mine as myDelegations,
  act as delegatedAct,
} from "../lib/delegated-administration-service.js";
import {
  open as openRecovery,
  pending as pendingRecoveries,
  reject as rejectRecovery,
  approveAndComplete,
  history as recoveryHistory,
} from "../lib/support-recovery-service.js";
import {
  getMine as myVisibility,
  saveMine as saveVisibility,
  viewProfile,
} from "../lib/profile-visibility-service.js";
import { sidOf } from "../lib/iam-signin-core.js";
export const registryIamRouter = Router();

/* ---- public (no token): the credential is the link / challenge ---- */
const hits = new Map<string, { n: number; at: number }>();
const throttle = (key: string, max = 20, windowMs = 600_000) => {
  const now = Date.now(),
    h = hits.get(key);
  if (!h || now - h.at > windowMs) {
    hits.set(key, { n: 1, at: now });
    return true;
  }
  return ++h.n <= max;
};
const pub = (path: string, schema: z.ZodTypeAny, run: (b: any, req: any) => Promise<unknown>) =>
  registryIamRouter.post(path, async (req, res) => {
    try {
      if (!throttle(`${path}|${req.ip}`))
        return res.status(429).json({ message: "Too many attempts. Wait a few minutes." });
      const p = schema.safeParse(req.body ?? {});
      if (!p.success) return res.status(400).json({ message: "Check what you entered." });
      res.json(await run(p.data, req));
    } catch (e) {
      sendError(res, e);
    }
  });
pub("/email/confirm", z.object({ token: z.string().min(20).max(200) }), (b) =>
  confirmEmail(b.token),
);
pub(
  "/mfa/verify-login",
  z.object({ challenge: z.string().min(20).max(200), code: z.string().min(6).max(20) }),
  (b, r) => completeSignIn(b.challenge, b.code, r.ip, r.get("user-agent")),
);
pub("/mfa/forced-setup/begin", z.object({ challenge: z.string().min(20).max(200) }), (b) =>
  beginForcedSetup(b.challenge),
);
pub(
  "/mfa/forced-setup/finish",
  z.object({ challenge: z.string().min(20).max(200), code: z.string().min(6).max(8) }),
  (b, r) => finishForcedSetup(b.challenge, b.code, r.ip, r.get("user-agent")),
);

/* ---- IAM013 e-mail / IAM014 phone ---- */
ep(
  registryIamRouter,
  "post",
  "/email/request",
  [],
  null,
  ({ actor }) => requestVerification(actor.id),
  200,
);
ep(registryIamRouter, "get", "/email/status", [], null, ({ actor }) =>
  verificationStatus(actor.id),
);
ep(
  registryIamRouter,
  "post",
  "/email/required",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ on: z.boolean() }),
  ({ actor, body }) => setRequireVerified(actor, body.on),
  200,
);
ep(registryIamRouter, "get", "/email/unverified", ["SUPER_ADMIN", "ICT_ADMIN"], null, ({ actor }) =>
  unverifiedCount(actor),
);
ep(
  registryIamRouter,
  "post",
  "/phone/request",
  [],
  null,
  ({ actor }) => requestPhoneCode(actor.id),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/phone/confirm",
  [],
  z.object({ code: z.string().min(4).max(10) }),
  ({ actor, body }) => confirmPhoneCode(actor.id, body.code),
  200,
);
ep(registryIamRouter, "get", "/phone/status", [], null, ({ actor }) => phoneStatus(actor.id));

/* ---- IAM018 MFA / SEC052 enforcement ---- */
ep(registryIamRouter, "get", "/mfa/status", [], null, ({ actor }) => mfaStatus(actor.id));
ep(
  registryIamRouter,
  "post",
  "/mfa/setup",
  [],
  null,
  ({ actor, req }) => beginSetup(actor.id, req.user!.email),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/mfa/confirm",
  [],
  z.object({ code: z.string().min(6).max(8) }),
  ({ actor, body }) => confirmSetup(actor.id, body.code),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/mfa/disable",
  [],
  z.object({ code: z.string().min(6).max(20) }),
  ({ actor, body }) => disableMfa(actor.id, body.code),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/mfa/recovery-codes",
  [],
  z.object({ code: z.string().min(6).max(8) }),
  ({ actor, body }) => regenerateRecovery(actor.id, body.code),
  200,
);
ep(
  registryIamRouter,
  "get",
  "/mfa/enforcement",
  ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"],
  null,
  () => enforcementStatus(),
);
ep(
  registryIamRouter,
  "post",
  "/mfa/enforcement",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ enforced: z.boolean(), graceDays: z.number().int() }),
  ({ actor, body }) => setEnforcement(actor, body.enforced, body.graceDays),
  200,
);
ep(
  registryIamRouter,
  "get",
  "/mfa/missing",
  ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"],
  null,
  ({ actor }) => withoutMfa(actor),
);
ep(
  registryIamRouter,
  "post",
  "/mfa/remind",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  ({ actor }) => remindMissing(actor),
  200,
);

/* ---- IAM021/022 sessions ---- */
ep(registryIamRouter, "get", "/sessions/limit", [], null, () => sessionLimit());
ep(
  registryIamRouter,
  "post",
  "/sessions/limit",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ maxSessions: z.number().int() }),
  ({ actor, body }) => setSessionLimit(actor, body.maxSessions),
  200,
);
ep(
  registryIamRouter,
  "get",
  "/sessions/usage",
  ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"],
  null,
  ({ actor }) => usageSummary(actor),
);
ep(registryIamRouter, "get", "/sessions/mine", [], null, ({ actor, req }) =>
  mySessions(actor.id, sidOf(req.headers.authorization)),
);
ep(
  registryIamRouter,
  "post",
  "/sessions/:id/end",
  [],
  null,
  ({ actor, id }) => endSession(actor.id, id),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/sessions/end-others",
  [],
  null,
  ({ actor, req }) => endOthers(actor.id, sidOf(req.headers.authorization)),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/sessions/admin-end/:id",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  ({ actor, id }) => adminEndAll(actor, id),
  200,
);

/* ---- IAM036 temporary accounts ---- */
ep(
  registryIamRouter,
  "get",
  "/temp-accounts",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  null,
  ({ actor }) => listTemporary(actor),
);
ep(
  registryIamRouter,
  "post",
  "/temp-accounts",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  z.object({ userId: z.string(), expiresAt: date, reason: z.string().max(300) }),
  ({ actor, body }) => markTemporary(actor, body.userId, body.expiresAt, body.reason),
);
ep(
  registryIamRouter,
  "post",
  "/temp-accounts/:id/extend",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  z.object({ expiresAt: date }),
  ({ actor, id, body }) => extendTemp(actor, id, body.expiresAt),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/temp-accounts/:id/permanent",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  null,
  ({ actor, id }) => makePermanent(actor, id),
  200,
);

/* ---- IAM039 notices / IAM037 policy / IAM045 visibility ---- */
ep(registryIamRouter, "get", "/login-notices", [], null, ({ actor }) => noticeSettings(actor.id));
ep(
  registryIamRouter,
  "post",
  "/login-notices",
  [],
  z.object({
    onNewDevice: z.boolean().optional(),
    onEveryLogin: z.boolean().optional(),
    onFailedAttempts: z.boolean().optional(),
  }),
  ({ actor, body }) => saveNoticeSettings(actor.id, body),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/login-notices/test",
  [],
  null,
  ({ actor }) => sendTest(actor.id),
  200,
);
ep(registryIamRouter, "get", "/password-policy", [], null, () => currentPolicy());
ep(
  registryIamRouter,
  "post",
  "/password-policy",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({
    minLength: z.number().int().optional(),
    minClasses: z.number().int().optional(),
    maxAgeDays: z.number().int().optional(),
    blockReuse: z.number().int().optional(),
  }),
  ({ actor, body }) => savePolicy(actor, body),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/password-policy/reset",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  ({ actor }) => resetPolicy(actor),
  200,
);
ep(registryIamRouter, "get", "/visibility", [], null, ({ actor }) => myVisibility(actor.id));
ep(
  registryIamRouter,
  "post",
  "/visibility",
  [],
  z.object({
    level: z.string().optional(),
    showEmail: z.boolean().optional(),
    showPhone: z.boolean().optional(),
    showPhoto: z.boolean().optional(),
    showLastSeen: z.boolean().optional(),
  }),
  ({ actor, body }) => saveVisibility(actor.id, body),
  200,
);
ep(registryIamRouter, "get", "/profile/:id", [], null, ({ actor, id }) => viewProfile(actor, id));

/* ---- IAM031 archive / IAM032 duplicates ---- */
ep(
  registryIamRouter,
  "get",
  "/archive",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  null,
  ({ actor }) => listArchived(actor),
);
ep(
  registryIamRouter,
  "post",
  "/archive/:id",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  z.object({ reason: z.string().max(300) }),
  ({ actor, id, body }) => archiveAccount(actor, id, body.reason),
);
ep(
  registryIamRouter,
  "post",
  "/archive/:id/restore",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  null,
  ({ actor, id }) => restoreAccount(actor, id),
  200,
);
ep(
  registryIamRouter,
  "get",
  "/duplicates",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  null,
  ({ actor }) => scanDuplicates(actor),
);
ep(
  registryIamRouter,
  "post",
  "/duplicates/check",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  z.object({ email: z.string().email(), phone: z.string().nullish(), name: z.string().nullish() }),
  ({ actor, body }) => checkNew(actor, body),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/duplicates/dismiss",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  z.object({ a: z.string(), b: z.string() }),
  ({ actor, body }) => dismissPair(actor, body.a, body.b),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/duplicates/confirm",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"],
  z.object({ a: z.string(), b: z.string() }),
  ({ actor, body }) => confirmPair(actor, body.a, body.b),
  200,
);

/* ---- IAM041 delegation / IAM042 recovery ---- */
ep(registryIamRouter, "get", "/delegations", [], null, ({ actor }) => myDelegations(actor.id));
ep(
  registryIamRouter,
  "post",
  "/delegations",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "HR_OFFICER"],
  z.object({
    delegateId: z.string(),
    actions: z.array(z.string()).min(1),
    expiresAt: date,
    reason: z.string().max(300).optional(),
  }),
  ({ actor, body }) =>
    grantDelegation(actor, body.delegateId, body.actions, body.expiresAt, body.reason),
);
ep(
  registryIamRouter,
  "post",
  "/delegations/:id/revoke",
  [],
  null,
  ({ actor, id }) => revokeDelegation(actor, id),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/delegations/act",
  [],
  z.object({ action: z.string(), targetId: z.string() }),
  ({ actor, body }) => delegatedAct(actor, body.action, body.targetId),
  200,
);
ep(
  registryIamRouter,
  "get",
  "/recovery",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"],
  null,
  ({ actor, q }) => (q("history") ? recoveryHistory(actor, q("userId")) : pendingRecoveries(actor)),
);
ep(
  registryIamRouter,
  "post",
  "/recovery",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"],
  z.object({
    targetUserId: z.string(),
    checks: z.record(z.boolean()),
    reason: z.string().max(500),
  }),
  ({ actor, body }) => openRecovery(actor, body.targetUserId, body.checks, body.reason),
);
ep(
  registryIamRouter,
  "post",
  "/recovery/:id/approve",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"],
  null,
  ({ actor, id }) => approveAndComplete(actor, id),
  200,
);
ep(
  registryIamRouter,
  "post",
  "/recovery/:id/reject",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"],
  null,
  ({ actor, id }) => rejectRecovery(actor, id),
  200,
);
void checkNew;
