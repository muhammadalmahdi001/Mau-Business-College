// A32 ENR020 — tells the student when their enrolment changes. A35 COM018: delivered through the pipeline (in-app + email, language, deduplicated); never blocks the change itself.
import { type ChangeKind } from "./enrolment-ops-rules.js";
import { notifyEnrolmentStatus } from "./enrolment-status-notification-service.js";

export async function notifyEnrolmentChange(
  enrollmentId: string,
  kind: ChangeKind,
  detail: { to?: string; message?: string; approved?: boolean } = {},
): Promise<boolean> {
  try {
    return await notifyEnrolmentStatus(enrollmentId, kind, detail);
  } catch (err) {
    console.error("Enrolment change notification failed", enrollmentId, err);
    return false;
  }
}
