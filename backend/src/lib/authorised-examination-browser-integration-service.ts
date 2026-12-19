// A46 INT024 — authorised examination browser integration: the LMS side of the contract with a separate proctoring subsystem. A learner who has accepted the notice (or has an approved alternative) gets a one-use signed launch address; the exam browser's identity (Safe Exam Browser settings key) is checked before the exam opens; the proctoring system reports the result by a signed callback that is accepted once and checked against the session. Needs PROCTOR_SECRET and PROCTOR_LAUNCH_URL; says so plainly when they are missing.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeRole, j, type Actor } from "./a44-kit.js";
import { notConfigured, env } from "./a45-intg-kit.js";
import { verifySignedBody } from "./a45-intg-rules.js";
import {
  newJti,
  launchClaims,
  signLaunch,
  verifyLaunch,
  checkBrowser,
  resultProblem,
  sessionTransition,
  minimiseResult,
  LAUNCH_TTL_SEC,
  type ProctorResult,
} from "./a46-int-rules.js";
import * as policy from "./privacy-aware-proctoring-integration-service.js";
import * as consent from "./proctoring-consent-and-disclosure-service.js";
import * as alt from "./accessibility-alternatives-to-proctoring-service.js";

const STAFF = [
  "SUPER_ADMIN",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "ICT_ADMIN",
  "QA_OFFICER",
] as const;
export async function issue(actor: Actor, assessmentId: string, now = new Date()) {
  const secret = env("PROCTOR_SECRET"),
    url = env("PROCTOR_LAUNCH_URL");
  if (!secret || !url)
    return notConfigured("The proctoring system", "PROCTOR_SECRET and PROCTOR_LAUNCH_URL");
  const p = await policy.get(assessmentId);
  if (!p.required) return fail(409, "This exam does not use proctoring.");
  if (await alt.hasApproved(actor.id, assessmentId))
    return fail(
      409,
      "You have an approved alternative arrangement, so you do not launch the proctoring browser.",
    );
  await consent.gate(actor.id, assessmentId);
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const jti = newJti(),
    sec = Math.floor(now.getTime() / 1000),
    token = signLaunch(secret, launchClaims(jti, assessmentId, actor.id, sec));
  await prisma.a46ProctorSession.updateMany({
    where: { assessmentId, userId: actor.id, status: "issued" },
    data: { status: "expired" },
  });
  const s = await prisma.a46ProctorSession.create({
    data: {
      assessmentId,
      userId: actor.id,
      jti,
      expiresAt: new Date(now.getTime() + LAUNCH_TTL_SEC * 1000),
    },
  });
  await audit(actor.id, "proctor.launch.issue", "A46ProctorSession", s.id, { assessmentId });
  return {
    sessionId: s.id,
    launchUrl: `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`,
    expiresAt: s.expiresAt,
  };
}
/** Called when the exam page loads: allowed only in an approved browser, and only with a live launched session. */
export async function admit(
  actor: Actor,
  assessmentId: string,
  req: { userAgent: string; url: string; headerHash?: string | null },
  now = new Date(),
) {
  const p = await policy.get(assessmentId);
  if (!p.required) return { admitted: true, reason: "not proctored" };
  if (await alt.hasApproved(actor.id, assessmentId))
    return { admitted: true, reason: "approved alternative" };
  const b = checkBrowser({
    userAgent: req.userAgent,
    url: req.url,
    headerHash: req.headerHash,
    allowed: p.allowedBrowsers,
    configKeys: p.browserKeys,
  });
  const s = await prisma.a46ProctorSession.findFirst({
    where: {
      assessmentId,
      userId: actor.id,
      status: { in: ["issued", "launched"] },
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!b.ok || !s) {
    await audit(actor.id, "proctor.admit.refused", "Assessment", assessmentId, {
      browser: b.browser,
      hadSession: !!s,
    });
    return {
      admitted: false,
      reason: !b.ok ? b.reason : "Launch the exam from the proctoring link first.",
    };
  }
  if (s.status === "issued")
    await prisma.a46ProctorSession.update({
      where: { id: s.id },
      data: { status: "launched", launchedAt: now, browserOk: true, browserName: b.browser },
    });
  return { admitted: true, reason: "approved browser", sessionId: s.id };
}
export const verifyToken = (token: string, now = new Date()) => {
  const secret = env("PROCTOR_SECRET");
  if (!secret) return notConfigured("The proctoring system", "PROCTOR_SECRET");
  return verifyLaunch(secret, token, Math.floor(now.getTime() / 1000));
};
/** Signed callback from the proctoring system. Headers: x-proctor-timestamp and x-proctor-signature (sha256=… over "timestamp.body"). Accepted once per session. */
export async function callback(
  rawBody: string,
  headers: { timestamp?: string; signature?: string },
  now = new Date(),
) {
  const secret = env("PROCTOR_SECRET");
  if (!secret) return notConfigured("The proctoring system", "PROCTOR_SECRET");
  if (
    !headers.timestamp ||
    !headers.signature ||
    !verifySignedBody(
      secret,
      rawBody,
      headers.timestamp,
      headers.signature,
      Math.floor(now.getTime() / 1000),
    )
  )
    return fail(401, "Bad signature.");
  let r: ProctorResult;
  try {
    r = JSON.parse(rawBody);
  } catch {
    return fail(400, "The body is not JSON.");
  }
  const bad = resultProblem(r);
  if (bad) return fail(400, bad);
  const s = await prisma.a46ProctorSession.findUnique({ where: { jti: r.jti } });
  if (!s) return fail(404, "Unknown session.");
  if (s.resultAt) return { accepted: false, duplicate: true };
  const t = sessionTransition(s.status, r.status);
  if (t) return fail(409, t);
  const p = await policy.get(s.assessmentId);
  const clean = minimiseResult(r, p);
  await prisma.a46ProctorSession.update({
    where: { id: s.id },
    data: { status: r.status, resultAt: now, result: j(clean) },
  });
  const flags = (r.flags ?? []).length;
  if (flags) await audit(null, "proctor.flags", "A46ProctorSession", s.id, { flags });
  return { accepted: true, flags };
}
export async function sessions(actor: Actor, assessmentId: string) {
  mustBeRole(actor, STAFF, "Only the examination office sees proctoring sessions.");
  return prisma.a46ProctorSession.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      status: true,
      browserName: true,
      launchedAt: true,
      resultAt: true,
      createdAt: true,
    },
    take: 1000,
  });
}
