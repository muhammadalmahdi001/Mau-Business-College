// A33 CER007 — multi-step approval chain on a certificate issue request (default registrar then principal; chain stored in SystemSetting certificate.approvalChain). The last approval issues the certificate.
import { prisma } from "./prisma.js";
import { chainFrom, stepDecisionProblem } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { decideIssueRequest } from "./certificate-issuance-gate-service.js";

const ISSUERS = ["REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"];
export async function getChain(): Promise<string[]> {
  const row = await prisma.systemSetting
    .findUnique({ where: { key: "certificate.approvalChain" } })
    .catch(() => null);
  const roles = chainFrom(row?.value);
  return ISSUERS.includes(roles[roles.length - 1]) ? roles : [...roles.slice(0, 3), "PRINCIPAL"];
}
export async function saveChain(roles: unknown, actorId: string) {
  const chain = chainFrom(roles);
  const value = ISSUERS.includes(chain[chain.length - 1])
    ? chain
    : [...chain.slice(0, 3), "PRINCIPAL"];
  await prisma.systemSetting.upsert({
    where: { key: "certificate.approvalChain" },
    create: {
      key: "certificate.approvalChain",
      value: value as unknown as object,
      updatedById: actorId,
    },
    update: { value: value as unknown as object, updatedById: actorId },
  });
  await audit(
    actorId,
    "CERTIFICATE_APPROVAL_CHAIN_CHANGED",
    "SystemSetting",
    "certificate.approvalChain",
    { chain: value },
  );
  return value;
}
export async function startChain(requestId: string, actorId: string) {
  const r = await prisma.certificateIssueRequest.findUnique({
    where: { id: requestId },
    select: { status: true },
  });
  if (!r) return fail(404, "Request not found.");
  if (r.status !== "pending") fail(409, "Only a pending request can enter the approval chain.");
  if (await prisma.certificateApprovalStep.count({ where: { requestId } }))
    fail(409, "This request already has an approval chain.");
  const chain = await getChain();
  await prisma.certificateApprovalStep.createMany({
    data: chain.map((role, i) => ({ requestId, stepNo: i + 1, role })),
  });
  await audit(actorId, "CERTIFICATE_APPROVAL_STARTED", "CertificateIssueRequest", requestId, {
    chain,
  });
  return chainStatus(requestId);
}
export const chainStatus = (requestId: string) =>
  prisma.certificateApprovalStep.findMany({ where: { requestId }, orderBy: { stepNo: "asc" } });
export async function decideStep(
  requestId: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const [steps, req] = await Promise.all([
    chainStatus(requestId),
    prisma.certificateIssueRequest.findUnique({
      where: { id: requestId },
      select: { requestedById: true, status: true },
    }),
  ]);
  if (!req || !steps.length) return fail(404, "There is no approval chain for that request.");
  if (req.status !== "pending") fail(409, "The request is already decided.");
  const step = steps.find((s) => s.status === "pending");
  if (!step) return fail(409, "Every step is already decided.");
  const bad = stepDecisionProblem(
    step,
    steps.filter((s) => s.stepNo < step.stepNo),
    actor,
    req.requestedById,
    approve,
    note,
  );
  if (bad) fail(409, bad);
  await prisma.certificateApprovalStep.update({
    where: { id: step.id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      note: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  const last = step.stepNo === steps.length;
  try {
    if (!approve) await decideIssueRequest(requestId, false, note, actor);
    else if (last) await decideIssueRequest(requestId, true, note, actor);
  } catch (e) {
    await prisma.certificateApprovalStep.update({
      where: { id: step.id },
      data: { status: "pending", decidedById: null, note: null, decidedAt: null },
    });
    throw e;
  }
  await audit(
    actor.id,
    approve ? "CERTIFICATE_STEP_APPROVED" : "CERTIFICATE_STEP_REFUSED",
    "CertificateApprovalStep",
    step.id,
    { stepNo: step.stepNo },
  );
  return chainStatus(requestId);
}
