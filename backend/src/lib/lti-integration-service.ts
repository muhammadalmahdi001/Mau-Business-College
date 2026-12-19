// A46 INTG031 — LTI 1.3 integration (this LMS is the platform): admins register external tools with their keys; the LMS keeps its own signing key (sealed with LTI_KEY_SECRET) and publishes it as a key set; a learner's launch is a one-use OIDC login (state, nonce, ten minutes) that ends in a signed id_token carrying a pseudonymous subject, roles, the course and the resource link. Launch requests are checked against the registered client, redirect address and nonce. Tool-signed messages (such as deep-linking responses) are verified against the tool's key.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeRole, mustOpenCourse, j, type Actor } from "./a44-kit.js";
import { env, notConfigured, realHttp, type Http } from "./a45-intg-kit.js";
import {
  toolProblem,
  newKeyPair,
  toJwk,
  sealPem,
  openPem,
  loginInitiation,
  authRequestProblem,
  buildIdTokenClaims,
  signIdToken,
  ltiRoles,
  ltiSubject,
  verifyToolJwt,
  launchTransition,
  rand,
} from "./a46-intg-rules.js";

const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
const secret = () =>
  env("LTI_KEY_SECRET") ||
  notConfigured("LTI", "LTI_KEY_SECRET (and PUBLIC_API_URL for the issuer)");
const issuer = () =>
  env("PUBLIC_API_URL").replace(/\/+$/, "") || notConfigured("LTI", "PUBLIC_API_URL");
export async function registerTool(
  actor: Actor,
  i: {
    name: string;
    loginUrl: string;
    redirectUris: string[];
    jwksUrl?: string;
    publicKeyPem?: string;
    deploymentId?: string;
  },
) {
  mustBeRole(actor, ADMIN, "Only administrators register LTI tools.");
  const bad = toolProblem(i);
  if (bad) return fail(400, bad);
  const clientId = `lms-${rand(8)}`;
  const row = await prisma.a46LtiTool.create({
    data: {
      name: i.name.trim(),
      clientId,
      loginUrl: i.loginUrl,
      redirectUris: j(i.redirectUris),
      jwksUrl: i.jwksUrl ?? null,
      publicKeyPem: i.publicKeyPem ?? null,
      deploymentId: i.deploymentId ?? "1",
      createdById: actor.id,
    },
  });
  await audit(actor.id, "lti.tool.register", "A46LtiTool", row.id, { name: i.name });
  return {
    id: row.id,
    clientId,
    deploymentId: row.deploymentId,
    platform: {
      issuer: env("PUBLIC_API_URL"),
      jwksUrl: `${env("PUBLIC_API_URL")}/api/registry-intg46-public/lti/jwks`,
      authUrl: `${env("PUBLIC_API_URL")}/api/registry-intg46-public/lti/auth`,
    },
  };
}
export async function tools(actor: Actor) {
  mustBeRole(actor, [...ADMIN, "QA_OFFICER", "AUDITOR"], "Not for your role.");
  return prisma.a46LtiTool.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      clientId: true,
      loginUrl: true,
      deploymentId: true,
      status: true,
      createdAt: true,
    },
    take: 200,
  });
}
export async function setStatus(actor: Actor, id: string, status: "active" | "disabled") {
  mustBeRole(actor, ADMIN, "Only administrators change tools.");
  const t = await prisma.a46LtiTool.findUnique({ where: { id } });
  if (!t) return fail(404, "Tool not found.");
  return prisma.a46LtiTool.update({ where: { id }, data: { status } });
}
async function activeKey() {
  let k = await prisma.a46LtiKey.findFirst({
    where: { active: true },
    orderBy: { createdAt: "desc" },
  });
  if (!k) {
    const p = newKeyPair();
    k = await prisma.a46LtiKey.create({
      data: { kid: p.kid, publicPem: p.publicPem, privatePem: sealPem(p.privatePem, secret()) },
    });
  }
  return k;
}
/** Public key set. Includes every key still active so a tool can verify during a rotation. */
export async function jwks() {
  secret();
  await activeKey();
  const ks = await prisma.a46LtiKey.findMany({ where: { active: true }, take: 5 });
  return { keys: ks.map((k) => toJwk(k.publicPem, k.kid)) };
}
export async function rotateKey(actor: Actor) {
  mustBeRole(actor, ADMIN, "Only administrators rotate keys.");
  const s = secret();
  const p = newKeyPair();
  const k = await prisma.a46LtiKey.create({
    data: { kid: p.kid, publicPem: p.publicPem, privatePem: sealPem(p.privatePem, s) },
  });
  await prisma.a46LtiKey.updateMany({
    where: {
      active: true,
      id: { not: k.id },
      createdAt: { lt: new Date(Date.now() - 7 * 86_400_000) },
    },
    data: { active: false },
  });
  await audit(actor.id, "lti.key.rotate", "A46LtiKey", k.id, {});
  return { kid: k.kid };
}
/** Step 1: the learner's page asks to launch. Returns the form the page posts to the tool's login address. */
export async function startLaunch(
  actor: Actor,
  toolId: string,
  i: { courseId?: string; resourceLinkId: string; targetLinkUri: string },
  now = new Date(),
) {
  const t = await prisma.a46LtiTool.findUnique({ where: { id: toolId } });
  if (!t || t.status !== "active") return fail(404, "Tool not found or switched off.");
  if (i.courseId) await mustOpenCourse(actor, i.courseId);
  const uris = t.redirectUris as unknown as string[];
  if (!i.targetLinkUri.startsWith("https://")) return fail(400, "The tool address must be https.");
  const l = await prisma.a46LtiLaunch.create({
    data: {
      toolId,
      userId: actor.id,
      courseId: i.courseId ?? null,
      state: rand(16),
      nonce: rand(16),
      expiresAt: new Date(now.getTime() + 600_000),
      messageType: "LtiResourceLinkRequest",
    },
  });
  void uris;
  return {
    launchId: l.id,
    action: t.loginUrl,
    method: "POST",
    fields: {
      ...loginInitiation({
        issuer: issuer(),
        clientId: t.clientId,
        deploymentId: t.deploymentId,
        loginHint: `${l.id}.${l.state}`,
        targetLinkUri: i.targetLinkUri,
        messageHint: i.resourceLinkId,
      }),
    },
  };
}
/** Step 2 (public, called by the tool's redirect): checks the request, burns the launch and returns the signed id_token and where to post it. */
export async function authorize(q: Record<string, string | undefined>, now = new Date()) {
  const [launchId, state] = (q.login_hint ?? "").split(".");
  const l = launchId ? await prisma.a46LtiLaunch.findUnique({ where: { id: launchId } }) : null;
  if (!l || l.state !== state) return fail(400, "Unknown launch.");
  const t = await prisma.a46LtiTool.findUnique({ where: { id: l.toolId } });
  if (!t || t.status !== "active") return fail(400, "Tool is switched off.");
  const bad = authRequestProblem(q, {
    clientId: t.clientId,
    redirectUris: t.redirectUris as unknown as string[],
  });
  if (bad) return fail(400, bad);
  const gone = launchTransition(l.status, l.expiresAt, now);
  if (gone) return fail(400, gone);
  const burn = await prisma.a46LtiLaunch.updateMany({
    where: { id: l.id, status: "started" },
    data: { status: "used", usedAt: now, nonce: q.nonce! },
  });
  if (!burn.count) return fail(400, "This launch was already used.");
  const user = await prisma.user.findUnique({
    where: { id: l.userId },
    select: { id: true, role: true },
  });
  if (!user) return fail(400, "User not found.");
  const stu = await prisma.student.findUnique({
    where: { userId: user.id },
    select: { fullName: true },
  });
  const course = l.courseId
    ? await prisma.course.findUnique({
        where: { id: l.courseId },
        select: { id: true, title: true },
      })
    : null;
  const key = await activeKey();
  const pem = openPem(key.privatePem, secret());
  const claims = buildIdTokenClaims(
    {
      issuer: issuer(),
      clientId: t.clientId,
      sub: ltiSubject(user.id, t.id, secret()),
      nonce: q.nonce!,
      deploymentId: t.deploymentId,
      targetLinkUri: q.lti_message_hint ? await targetOf(q) : await targetOf(q),
      resourceLinkId: q.lti_message_hint ?? l.id,
      contextId: course?.id,
      contextTitle: course?.title,
      roles: ltiRoles(user.role),
      name: stu?.fullName ?? null,
    },
    Math.floor(now.getTime() / 1000),
  );
  await prisma.a46ToolLaunchLog
    .create({
      data: { toolId: t.id, userId: user.id, courseId: l.courseId, outcome: "ok", detail: "lti" },
    })
    .catch(() => undefined);
  return {
    redirectUri: q.redirect_uri!,
    method: "POST",
    fields: { id_token: signIdToken(claims, pem, key.kid), state: q.state! },
  };
}
const targetOf = async (q: Record<string, string | undefined>) =>
  q.target_link_uri ?? q.redirect_uri ?? "";
/** Verifies a message the tool signed (for example a deep-linking response) against its registered key or key set. */
export async function verifyToolMessage(
  toolId: string,
  token: string,
  opts: { nonce?: string; http?: Http } = {},
) {
  const t = await prisma.a46LtiTool.findUnique({ where: { id: toolId } });
  if (!t) return fail(404, "Tool not found.");
  let pem = t.publicKeyPem;
  if (!pem && t.jwksUrl) {
    const r = await (opts.http ?? realHttp)(t.jwksUrl, { method: "GET" });
    if (r.status !== 200) return fail(502, "The tool's key set could not be read.");
    const kid = (jsonHeader(token) as { kid?: string }).kid;
    const jwk = (JSON.parse(r.body) as { keys: any[] }).keys.find((k) => !kid || k.kid === kid);
    if (!jwk) return fail(400, "The tool's key set has no matching key.");
    const { createPublicKey } = await import("node:crypto");
    pem = createPublicKey({ key: jwk, format: "jwk" })
      .export({ type: "spki", format: "pem" })
      .toString();
  }
  const v = verifyToolJwt(token, pem!, {
    issuer: t.clientId,
    audience: issuer(),
    nonce: opts.nonce,
  });
  if (!v.ok) return fail(401, `The tool's message was refused: ${v.reason}`);
  return { ok: true, claims: v.claims };
}
const jsonHeader = (t: string) => {
  try {
    return JSON.parse(Buffer.from(t.split(".")[0], "base64url").toString());
  } catch {
    return {};
  }
};
export async function recentLaunches(actor: Actor, toolId?: string) {
  mustBeRole(actor, [...ADMIN, "QA_OFFICER", "AUDITOR"], "Not for your role.");
  return prisma.a46ToolLaunchLog.findMany({
    where: toolId ? { toolId } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
