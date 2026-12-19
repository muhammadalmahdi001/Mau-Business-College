// A46 INT027 — proctoring consent and disclosure: the notice a learner must read is built from the exam's actual proctoring policy and stored as a numbered version; each learner's acceptance is recorded per exam and version (with address and time), can be withdrawn, and the exam will not open without a current acceptance or an approved alternative. A policy change makes the old acceptance stale.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeRole, mustOpenCourse, type Actor } from "./a44-kit.js";
import * as policy from "./privacy-aware-proctoring-integration-service.js";
import * as alt from "./accessibility-alternatives-to-proctoring-service.js";
import { noticeText, consentState, consentMessage } from "./a46-int-rules.js";

export async function publishNotice(actor: Actor, assessmentId: string) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR"],
    "Only the examination office publishes proctoring notices.",
  );
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { title: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const p = await policy.get(assessmentId);
  if (!p.required) return fail(409, "Turn proctoring on in the exam's policy first.");
  const last = await prisma.a46ProctorConsentText.findFirst({
    where: { assessmentId },
    orderBy: { version: "desc" },
  });
  const body = noticeText(p, a.title, (last?.version ?? 0) + 1);
  if (last && last.body.replace(/version \d+/, "") === body.replace(/version \d+/, ""))
    return { version: last.version, unchanged: true, body: last.body };
  await prisma.a46ProctorConsentText.updateMany({
    where: { assessmentId, active: true },
    data: { active: false },
  });
  const row = await prisma.a46ProctorConsentText.create({
    data: { assessmentId, version: (last?.version ?? 0) + 1, body, createdById: actor.id },
  });
  await audit(actor.id, "proctor.notice.publish", "A46ProctorConsentText", row.id, {
    assessmentId,
    version: row.version,
  });
  return { version: row.version, unchanged: false, body };
}
const current = (assessmentId: string) =>
  prisma.a46ProctorConsentText.findFirst({
    where: { assessmentId, active: true },
    orderBy: { version: "desc" },
  });
export async function notice(actor: Actor, assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  await mustOpenCourse(actor, a.courseId);
  const t = await current(assessmentId);
  if (!t) return { required: false, notice: null };
  const mine = await prisma.a46ProctorConsent.findMany({
    where: { userId: actor.id, assessmentId },
  });
  const st = consentState(t.version, mine);
  return {
    required: true,
    version: t.version,
    body: t.body,
    state: st,
    message: consentMessage(st),
  };
}
export async function accept(
  actor: Actor,
  assessmentId: string,
  version: number,
  ip?: string | null,
) {
  const t = await current(assessmentId);
  if (!t) return fail(404, "There is no proctoring notice for this exam.");
  if (t.version !== version)
    return fail(409, "The notice changed while you were reading. Reload and read the new version.");
  const row = await prisma.a46ProctorConsent.upsert({
    where: { userId_assessmentId_version: { userId: actor.id, assessmentId, version } },
    create: { userId: actor.id, assessmentId, version, ipAddress: ip ?? null },
    update: { withdrawnAt: null, acceptedAt: new Date(), ipAddress: ip ?? null },
  });
  await audit(actor.id, "proctor.consent.accept", "A46ProctorConsent", row.id, {
    assessmentId,
    version,
  });
  return { accepted: true, version };
}
export async function withdraw(actor: Actor, assessmentId: string) {
  const t = await current(assessmentId);
  if (!t) return fail(404, "No notice.");
  const r = await prisma.a46ProctorConsent.updateMany({
    where: { userId: actor.id, assessmentId, version: t.version, withdrawnAt: null },
    data: { withdrawnAt: new Date() },
  });
  if (!r.count) return fail(404, "You had not accepted this notice.");
  await audit(actor.id, "proctor.consent.withdraw", "Assessment", assessmentId, {});
  return {
    withdrawn: true,
    next: "Ask for an alternative arrangement, or accept the notice again before the exam.",
  };
}
/** Throws 409 unless proctoring is off, an alternative is approved, or the learner has a current, unwithdrawn acceptance. Called when an exam attempt opens. */
export async function gate(userId: string, assessmentId: string) {
  const p = await policy.get(assessmentId);
  if (!p.required) return;
  if (await alt.hasApproved(userId, assessmentId)) return;
  const t = await current(assessmentId);
  if (!t)
    return fail(
      409,
      "This exam needs a proctoring notice and none has been published yet. Please contact the examination office.",
    );
  const st = consentState(
    t.version,
    await prisma.a46ProctorConsent.findMany({ where: { userId, assessmentId } }),
  );
  if (st !== "accepted") fail(409, consentMessage(st) ?? "Accept the proctoring notice first.");
}
export async function report(actor: Actor, assessmentId: string) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "AUDITOR", "QA_OFFICER"],
    "Not for your role.",
  );
  const t = await current(assessmentId);
  const rows = await prisma.a46ProctorConsent.findMany({
    where: { assessmentId },
    select: { userId: true, version: true, acceptedAt: true, withdrawnAt: true },
    take: 5000,
  });
  return {
    currentVersion: t?.version ?? null,
    accepted: rows.filter((r) => r.version === t?.version && !r.withdrawnAt).length,
    withdrawn: rows.filter((r) => r.withdrawnAt).length,
    older: rows.filter((r) => r.version !== t?.version).length,
  };
}
