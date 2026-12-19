// A35 EXT001/EXT003/EXT004/EXT016/EXT019/EXT020 — the single gate every examiner read goes through. Hooked into examiner-service.requireGrant, so the A18 paper, queue and review routes now refuse an examiner whose appointment is not live, who has a conflict, who hasn't accepted the current terms, or (when switched on) whose identity isn't verified. Every decision is written to ExaminerAccessLog.
import { prisma } from "./prisma.js";
import {
  CONFIDENTIALITY_VERSION,
  gateDecision,
  verificationState,
  type GateInput,
} from "./a35-ext-rules.js";
import { settingOn } from "./a35-kit.js";

export const REQUIRE_ID_SETTING = "examiner.requireVerifiedId";
type Grant = {
  id: string;
  status: string;
  validFrom: Date;
  validTo: Date;
  conflictOfInterest: boolean | null;
  confidentialityAcceptedAt: Date | null;
};

export async function gateFor(
  grant: Grant,
  examinerUserId: string,
  courseId: string | null,
  now = new Date(),
) {
  const [meta, conflict, requireVerification] = await Promise.all([
    prisma.examinerAppointmentMeta.findUnique({ where: { assignmentId: grant.id } }),
    courseId
      ? prisma.examinerCourseConflict.findFirst({
          where: { examinerUserId, courseId },
          select: { id: true },
        })
      : Promise.resolve(null),
    settingOn(REQUIRE_ID_SETTING),
  ]);
  const input: GateInput = {
    status: grant.status,
    validFrom: grant.validFrom,
    validTo: grant.validTo,
    conflictOfInterest: grant.conflictOfInterest,
    acceptedAt: grant.confidentialityAcceptedAt,
    ackVersion:
      meta?.lastAckVersion ?? (grant.confidentialityAcceptedAt ? CONFIDENTIALITY_VERSION : null),
    verification: verificationState(meta),
    courseConflict: !!conflict,
    requireVerification,
  };
  return gateDecision(input, now);
}

/** Records the decision either way and returns it; callers throw when not allowed. */
export async function logAccess(
  examinerUserId: string,
  grant: Grant | null,
  courseId: string | null,
  scope: string,
  action: string,
  allowed: boolean,
  detail: Record<string, unknown> = {},
) {
  await prisma.examinerAccessLog
    .create({
      data: {
        examinerUserId,
        assignmentId: grant?.id ?? null,
        courseId,
        scope,
        action,
        allowed,
        detail: detail as object,
      },
    })
    .catch(() => undefined);
}

export class ExaminerGateError extends Error {
  constructor(
    message: string,
    public status = 403,
  ) {
    super(message);
  }
}

/** Throws unless the examiner may act now. A refusal is itself logged. */
export async function requireExaminerAccess(
  examinerUserId: string,
  grant: Grant,
  courseId: string | null,
  scope: string,
  action: string,
  detail: Record<string, unknown> = {},
) {
  const d = await gateFor(grant, examinerUserId, courseId);
  await logAccess(
    examinerUserId,
    grant,
    courseId,
    scope,
    action,
    d.allowed,
    d.allowed ? detail : { ...detail, reason: d.reason },
  );
  if (!d.allowed) throw new ExaminerGateError(d.reason ?? "You can't open this right now.");
  return d;
}
