// A32 CER025 — no one issues an official certificate on their own say-so: only authorised roles issue directly, everyone else files a request a different authorised person approves; students can never issue; ineligible students are refused with reasons.
import { chainFrom } from "./a33-registry-rules.js"; // A33 CER007
import { prisma } from "./prisma.js";
import {
  DEFAULT_CERT_POLICY,
  issuePath,
  issueRequestDecisionProblem,
  normaliseCertPolicy,
  type CertPolicy,
} from "./certificate-ops-rules.js";
import { evaluateEligibility } from "./certificate-eligibility-service.js";
import { recordCertificateEvent } from "./certificate-event-service.js";
import { issueCourseCertificate } from "./course-certificate-service.js";

const KEY = "certificate.policy";
const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function getCertPolicy(): Promise<CertPolicy> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  return row ? normaliseCertPolicy(row.value) : DEFAULT_CERT_POLICY;
}
export async function saveCertPolicy(input: unknown, actorId: string) {
  const value = normaliseCertPolicy(input);
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: value as object, updatedById: actorId },
    update: { value: value as object, updatedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATE_POLICY_CHANGED",
      entityType: "SystemSetting",
      entityId: KEY,
      metadata: value as object,
    },
  });
  return value;
}
/** Used by the issue route: refuses ineligible students and sends non-authorised issuers to the request path. Returns "direct" when the caller may go on to issue. */
export async function gateIssue(
  actor: { id: string; role: string },
  courseId: string,
  studentId: string,
  grade: unknown,
): Promise<{ mode: "direct" } | { mode: "requested"; requestId: string }> {
  const policy = await getCertPolicy();
  const path = issuePath(policy, actor.role);
  if (path === "denied") fail(403, "Your account cannot issue certificates.");
  const e = await evaluateEligibility(studentId, courseId);
  if (!e.eligible) {
    await recordCertificateEvent({
      courseId,
      studentId,
      kind: "blocked",
      actorId: actor.id,
      detail: e.reasons.join("; "),
    });
    fail(409, `This student is not eligible yet: ${e.reasons.join(" ")}`);
  }
  if (path === "direct") return { mode: "direct" };
  if (
    await prisma.certificateIssueRequest.findFirst({
      where: { courseId, studentId, status: "pending" },
      select: { id: true },
    })
  )
    fail(409, "A request for this certificate is already waiting for approval.");
  const req = await prisma.certificateIssueRequest.create({
    data: {
      courseId,
      studentId,
      grade: typeof grade === "string" ? grade : null,
      requestedById: actor.id,
    },
  });
  if (
    await prisma.systemSetting
      .findUnique({ where: { key: "certificate.approvalChain" } })
      .catch(() => null)
  ) {
    // A33 CER007: a configured chain starts automatically
    const roles = chainFrom(
      (await prisma.systemSetting.findUnique({ where: { key: "certificate.approvalChain" } }))
        ?.value,
    );
    await prisma.certificateApprovalStep.createMany({
      data: roles.map((role, i) => ({ requestId: req.id, stepNo: i + 1, role })),
    });
  }
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "CERTIFICATE_ISSUE_REQUESTED",
      entityType: "CertificateIssueRequest",
      entityId: req.id,
    },
  });
  return { mode: "requested", requestId: req.id };
}
export async function decideIssueRequest(
  id: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const r = await prisma.certificateIssueRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const open = await prisma.certificateApprovalStep.count({
    where: { requestId: id, status: { notIn: ["approved"] } },
  }); // A33 CER007
  if (approve && open > 0)
    fail(409, "This request goes through the approval chain; use the approval steps.");
  const policy = await getCertPolicy();
  const bad = issueRequestDecisionProblem(r, actor.id, actor.role, policy, approve, note);
  if (bad) fail(409, bad);
  let certificateId: string | null = null;
  if (approve) {
    const e = await evaluateEligibility(r.studentId, r.courseId);
    if (!e.eligible) fail(409, `The student is no longer eligible: ${e.reasons.join(" ")}`);
    const cert = await issueCourseCertificate(actor, r.courseId, r.studentId, r.grade ?? "Pass");
    certificateId = cert.id;
    await recordCertificateEvent({
      certificateId,
      courseId: r.courseId,
      studentId: r.studentId,
      kind: "request_approved",
      actorId: actor.id,
      detail: `Requested by ${r.requestedById}`,
    });
  } else
    await recordCertificateEvent({
      courseId: r.courseId,
      studentId: r.studentId,
      kind: "blocked",
      actorId: actor.id,
      detail: note ?? "Refused",
    });
  return prisma.certificateIssueRequest.update({
    where: { id },
    data: {
      status: approve ? "issued" : "rejected",
      decidedById: actor.id,
      decisionNote: note?.trim() || null,
      certificateId,
      decidedAt: new Date(),
    },
  });
}
export async function listIssueRequests(status?: string) {
  return prisma.certificateIssueRequest.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
