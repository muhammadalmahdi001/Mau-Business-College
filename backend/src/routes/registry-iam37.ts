// A37 IAM — mounted at /api/registry-iam37. Thin wrappers over the IAM services. Public endpoints (invitation accept, SSO start/callback, provider list) carry their own credential
// (link token / OIDC state) and a per-network throttle.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import {
  setPolicy as setStaffMfa,
  policy as staffMfaPolicy,
  whoIsAffected as managersAffected,
} from "../lib/course-manager-auth-service.js";
import { assessorsWithoutMfa } from "../lib/assessor-auth-service.js";
import {
  grant as grantObserver,
  revoke as revokeObserver,
  myGrants,
  viewCourse,
  viewStudent,
  listForAccount,
} from "../lib/observer-account-service.js";
import {
  invite,
  revoke as revokeInvite,
  list as listInvites,
  accept as acceptInvite,
} from "../lib/account-invitation-service.js";
import { watchList } from "../lib/account-recovery-hardening-service.js";
import {
  addTarget,
  setActive as setLogoutActive,
  targets as logoutTargets,
  status as logoutStatus,
  deliverDue,
} from "../lib/logout-fanout-service.js";
import {
  startOnboarding,
  startOffboarding,
  board as taskBoard,
  completeTask,
} from "../lib/onboarding-offboarding-service.js";
import { setEnabled as setAbuse } from "../lib/abuse-challenge-service.js";
import {
  register as registerIdp,
  discover as discoverIdp,
  setEnabled as setIdpEnabled,
  list as listIdps,
  publicList as publicIdps,
  linkedAccounts,
  unlink,
} from "../lib/identity-provider-service.js";
import { start as ssoStart, finish as ssoFinish } from "../lib/sso-login-service.js";
export const registryIam37Router = Router();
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
const origin = () =>
  (process.env.FRONTEND_ORIGIN ?? "").split(",")[0]?.trim() || "http://localhost:5173";
/* ---- public ---- */
registryIam37Router.post("/invitations/accept", async (req, res) => {
  try {
    if (!throttle(`acc|${req.ip}`))
      return res.status(429).json({ message: "Too many attempts. Wait a few minutes." });
    const b = z
      .object({
        token: z.string().min(20).max(200),
        password: z.string().min(1).max(200),
        name: z.string().max(120).default(""),
      })
      .safeParse(req.body ?? {});
    if (!b.success) return res.status(400).json({ message: "Check what you entered." });
    res.status(201).json(await acceptInvite(b.data.token, b.data.password, b.data.name));
  } catch (e) {
    const st = (e as { status?: number }).status ?? 500;
    res
      .status(st)
      .json({ message: st === 500 ? "Something went wrong on our side." : (e as Error).message });
  }
});
registryIam37Router.get("/sso/providers", async (_req, res) => {
  try {
    res.json(await publicIdps());
  } catch {
    res.status(500).json({ message: "Something went wrong on our side." });
  }
});
registryIam37Router.post("/sso/start", async (req, res) => {
  try {
    if (!throttle(`ssos|${req.ip}`, 30))
      return res.status(429).json({ message: "Too many attempts." });
    const b = z.object({ providerId: z.string().max(60) }).safeParse(req.body ?? {});
    if (!b.success) return res.status(400).json({ message: "Choose a sign-in method." });
    res.json(await ssoStart(b.data.providerId, `${origin()}/sso/callback`));
  } catch (e) {
    const st = (e as { status?: number }).status ?? 500;
    res
      .status(st)
      .json({ message: st === 500 ? "Something went wrong on our side." : (e as Error).message });
  }
});
registryIam37Router.post("/sso/callback", async (req, res) => {
  try {
    if (!throttle(`ssoc|${req.ip}`, 30))
      return res.status(429).json({ message: "Too many attempts." });
    const b = z
      .object({ state: z.string().max(100), code: z.string().max(2000) })
      .safeParse(req.body ?? {});
    if (!b.success) return res.status(400).json({ message: "The sign-in response is incomplete." });
    const out = await ssoFinish(
      { ...b.data, redirectUri: `${origin()}/sso/callback`, ip: req.ip, ua: req.get("user-agent") },
      {
        jwksUri: async (issuer) => {
          const d = (await (
            await fetch(`${issuer}/.well-known/openid-configuration`, {
              signal: AbortSignal.timeout(8000),
            })
          ).json()) as { jwks_uri: string };
          return d.jwks_uri;
        },
      },
    );
    res.status("token" in out ? 200 : 202).json(out);
  } catch (e) {
    const st = (e as { status?: number }).status ?? 500;
    res
      .status(st)
      .json({ message: st === 500 ? "Something went wrong on our side." : (e as Error).message });
  }
});
/* IAM005 / IAM007 */
ep(
  registryIam37Router,
  "get",
  "/staff-mfa",
  ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"],
  null,
  () => staffMfaPolicy(),
);
ep(
  registryIam37Router,
  "post",
  "/staff-mfa",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ courseManagers: z.boolean(), assessors: z.boolean(), graceDays: z.number().int() }),
  ({ actor, body }) => setStaffMfa(actor, body),
  200,
);
ep(registryIam37Router, "get", "/staff-mfa/course-managers", [], null, ({ actor }) =>
  managersAffected(actor),
);
ep(registryIam37Router, "get", "/staff-mfa/assessors", [], null, ({ actor }) =>
  assessorsWithoutMfa(actor),
);
/* IAM009 */
ep(
  registryIam37Router,
  "post",
  "/observers/grants",
  [],
  z.object({
    userId: z.string(),
    scope: z.enum(["course", "student"]),
    courseId: z.string().optional(),
    studentId: z.string().optional(),
    expiresAt: date,
  }),
  ({ actor, body }) => grantObserver(actor, body),
);
ep(
  registryIam37Router,
  "post",
  "/observers/grants/:id/revoke",
  [],
  null,
  ({ actor, id }) => revokeObserver(actor, id),
  200,
);
ep(registryIam37Router, "get", "/observers/accounts/:id/grants", [], null, ({ actor, id }) =>
  listForAccount(actor, id),
);
ep(registryIam37Router, "get", "/observer/my-grants", ["OBSERVER"], null, ({ actor }) =>
  myGrants(actor.id),
);
ep(registryIam37Router, "get", "/observer/course/:id", ["OBSERVER"], null, ({ actor, id }) =>
  viewCourse(actor.id, id),
);
ep(registryIam37Router, "get", "/observer/student/:id", ["OBSERVER"], null, ({ actor, id }) =>
  viewStudent(actor.id, id),
);
/* IAM010 */
ep(registryIam37Router, "get", "/invitations", [], null, ({ actor }) => listInvites(actor));
ep(
  registryIam37Router,
  "post",
  "/invitations",
  [],
  z.object({
    email: z.string().email(),
    role: z.string().min(3),
    note: z.string().max(300).optional(),
    courseId: z.string().optional(),
  }),
  ({ actor, body }) => invite(actor, body, origin()),
);
ep(
  registryIam37Router,
  "post",
  "/invitations/:id/revoke",
  [],
  null,
  ({ actor, id }) => revokeInvite(actor, id),
  200,
);
/* IAM017 */
ep(registryIam37Router, "get", "/recovery-watch", [], null, ({ actor }) => watchList(actor));
/* IAM028 */
ep(
  registryIam37Router,
  "post",
  "/abuse-challenge/switch",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ on: z.boolean() }),
  ({ actor, body }) => setAbuse(actor, body.on),
  200,
);
/* IAM029 */
ep(registryIam37Router, "get", "/logout-targets", [], null, ({ actor }) => logoutTargets(actor));
ep(
  registryIam37Router,
  "post",
  "/logout-targets",
  [],
  z.object({ name: z.string(), url: z.string(), secretEnv: z.string() }),
  ({ actor, body }) => addTarget(actor, body),
);
ep(
  registryIam37Router,
  "post",
  "/logout-targets/:id/active",
  [],
  z.object({ active: z.boolean() }),
  ({ actor, id, body }) => setLogoutActive(actor, id, body.active),
  200,
);
ep(registryIam37Router, "get", "/logout-targets/status", [], null, ({ actor }) =>
  logoutStatus(actor),
);
ep(
  registryIam37Router,
  "post",
  "/logout-targets/deliver-now",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  () => deliverDue(),
  200,
);
/* IAM044 */
ep(
  registryIam37Router,
  "post",
  "/lifecycle/:id/onboard",
  [],
  null,
  ({ actor, id }) => startOnboarding(actor, id),
  200,
);
ep(registryIam37Router, "get", "/lifecycle/:id/onboarding", [], null, ({ actor, id }) =>
  taskBoard(actor, id, "onboarding"),
);
ep(
  registryIam37Router,
  "post",
  "/lifecycle/:id/offboard",
  [],
  z.object({ successorId: z.string().optional(), reason: z.string().default("") }),
  ({ actor, id, body }) => startOffboarding(actor, id, body.successorId ?? null, body.reason),
  200,
);
ep(registryIam37Router, "get", "/lifecycle/:id/offboarding", [], null, ({ actor, id }) =>
  taskBoard(actor, id, "offboarding"),
);
ep(
  registryIam37Router,
  "post",
  "/lifecycle/:id/task",
  [],
  z.object({
    kind: z.enum(["onboarding", "offboarding"]),
    key: z.string(),
    skip: z.boolean().default(false),
  }),
  ({ actor, id, body }) => completeTask(actor, id, body.kind, body.key, body.skip),
  200,
);
/* IAM019 / IAM035 */
ep(registryIam37Router, "get", "/idp", [], null, ({ actor }) => listIdps(actor));
ep(
  registryIam37Router,
  "post",
  "/idp",
  [],
  z.object({
    name: z.string(),
    issuer: z.string(),
    clientId: z.string(),
    clientSecretEnv: z.string(),
    authUrl: z.string(),
    tokenUrl: z.string(),
    scopes: z.array(z.string()).optional(),
    allowedDomains: z.array(z.string()).optional(),
    roleMap: z.record(z.string()).optional(),
    defaultRole: z.string(),
    autoProvision: z.boolean().optional(),
  }),
  ({ actor, body }) => registerIdp(actor, body),
);
ep(
  registryIam37Router,
  "post",
  "/idp/:id/discover",
  [],
  null,
  ({ actor, id }) => discoverIdp(actor, id),
  200,
);
ep(
  registryIam37Router,
  "post",
  "/idp/:id/enabled",
  [],
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => setIdpEnabled(actor, id, body.enabled),
  200,
);
ep(registryIam37Router, "get", "/idp/linked/:id", [], null, ({ actor, id }) =>
  linkedAccounts(actor, id),
);
ep(
  registryIam37Router,
  "post",
  "/idp/links/:id/unlink",
  [],
  null,
  ({ actor, id }) => unlink(actor, id),
  200,
);
