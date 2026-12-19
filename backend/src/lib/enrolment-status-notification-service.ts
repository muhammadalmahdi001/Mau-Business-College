// A35 COM018 — enrolment status notifications: enrolment changes (A32 ENR020: enrolled, withdrawn, transferred, completed, deferred…) are delivered through the pipeline — in-app always (it is an essential category), email as well — in the learner's language with the same wording rules as before. notifyEnrolmentChange calls this.
import { prisma } from "./prisma.js";
import { changeNotice, type ChangeKind } from "./enrolment-ops-rules.js";
import { eventNotice } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";

export async function notifyEnrolmentStatus(
  enrollmentId: string,
  kind: ChangeKind,
  detail: { to?: string; message?: string; approved?: boolean } = {},
): Promise<boolean> {
  const e = await prisma.enrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      status: true,
      student: { select: { userId: true } },
      unit: { select: { code: true, title: true } },
    },
  });
  if (!e) return false;
  const n = changeNotice(kind, {
    ...detail,
    unit: e.unit ? `${e.unit.code} ${e.unit.title}` : undefined,
  });
  const lang =
    (
      await prisma.studentPreference.findFirst({
        where: { studentUserId: e.student.userId },
        select: { language: true },
      })
    )?.language ?? "en";
  const c =
    lang === "en"
      ? n
      : eventNotice("enrolment", lang, { title: e.unit ? e.unit.code : "", detail: n.body });
  const r = await deliver({
    userId: e.student.userId,
    title: lang === "en" ? n.title : c.title,
    body: lang === "en" ? n.body : c.body,
    category: "enrolment",
    channels: ["in_app", "email"],
    ref: `enrol:${e.id}:${kind}:${e.status}`,
    dedupeWindowMin: 60,
  });
  return r.some((x) => x.status === "sent" || x.status === "deferred");
}
