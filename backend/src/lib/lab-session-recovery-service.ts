// A37 SIM016 — simulation session recovery. If a learner's browser closes, the connection drops or the lab restarts, they can come back: recover() looks at the visit — within 12 hours of the last
// activity it re-issues a fresh single-use assertion and a resume link carrying the lab's own resume reference, so they continue where they stopped; older than that it tells them to start the visit again
// (their work inside the lab is kept by the lab). Lab activity events from the webhook keep lastActivityAt current. A sweep closes visits abandoned for over 24 hours.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { issueSsoAssertion } from "../integration/signing.js";
import { recoverability, resumeLink, staleLaunch } from "./a37-sim-rules.js";
import { resolve } from "./ict-lab-integration-service.js";
import { record } from "./lab-access-audit-service.js";
export async function myOpenVisits(actor: { id: string }, now = new Date()) {
  const ls = await prisma.labLaunch.findMany({
    where: { userId: actor.id, status: { in: ["issued", "opened"] } },
    orderBy: { issuedAt: "desc" },
    take: 10,
  });
  return ls.map((l) => ({
    launchId: l.id,
    labCode: l.labCode,
    unitId: l.unitId,
    lessonId: l.lessonId,
    issuedAt: l.issuedAt,
    lastActivityAt: l.lastActivityAt,
    ...recoverability(l, now),
  }));
}
export async function recover(
  actor: { id: string; role: string },
  launchId: string,
  ip?: string | null,
  now = new Date(),
) {
  const l =
    (await prisma.labLaunch.findFirst({ where: { id: launchId, userId: actor.id } })) ??
    fail(404, "Lab visit not found.");
  const r = recoverability(l, now);
  if (r.action === "closed") return fail(409, r.reason);
  if (r.action === "restart")
    return { action: "restart" as const, reason: r.reason, lessonId: l.lessonId };
  const lab = await resolve(l.labCode);
  if (!lab?.enabled)
    return fail(
      503,
      "The lab is not available right now. Try again shortly, or report the problem.",
    );
  const { assertion } = issueSsoAssertion(lab.secret, {
    sub: actor.id,
    portalUserId: actor.id,
    portalStudentId: l.studentId ?? undefined,
    roles: [actor.role],
  });
  await prisma.labLaunch.update({
    where: { id: l.id },
    data: { status: "opened", lastActivityAt: now },
  });
  await record({
    userId: actor.id,
    role: actor.role,
    action: "launch",
    labCode: l.labCode,
    unitId: l.unitId,
    studentId: l.studentId,
    ref: `resume:${l.activityRef}`,
    ip,
  });
  return {
    action: "resume" as const,
    reason: r.reason,
    url: `${resumeLink(lab.url, l.activityRef, l.resumeRef)}&state=${encodeURIComponent(l.state)}`,
    assertion,
    expiresInSeconds: 60,
  };
}
/** Called by the lab-events processor when the lab reports activity for a learner, keeping recovery windows accurate. */
export async function touch(
  studentId: string,
  unitId: string | null,
  resumeRef: string | null,
  now = new Date(),
) {
  const r = await prisma.labLaunch.updateMany({
    where: { studentId, ...(unitId ? { unitId } : {}), status: { in: ["issued", "opened"] } },
    data: { lastActivityAt: now, status: "opened", ...(resumeRef ? { resumeRef } : {}) },
  });
  return r.count;
}
export async function sweepStale(now = new Date()) {
  const rows = await prisma.labLaunch.findMany({
    where: { status: { in: ["issued", "opened"] }, returnedAt: null },
    take: 2000,
  });
  const ids = rows.filter((l) => staleLaunch(l, now)).map((l) => l.id);
  if (!ids.length) return { closed: 0 };
  await prisma.labLaunch.updateMany({ where: { id: { in: ids } }, data: { status: "expired" } });
  return { closed: ids.length };
}
