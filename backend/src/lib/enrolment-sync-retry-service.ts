// A32 ENR030 — retry an open failed sync, with exponential backoff so a down Moodle is not hammered.
import { prisma } from "./prisma.js";
import { retryBackoffMinutes } from "./enrolment-ops-rules.js";
import { syncMoodleEnrolment } from "./course-enrolment-sync.js";

export async function retryFailure(id: string) {
  const f = await prisma.enrolmentSyncFailure.findUnique({ where: { id } });
  if (!f || f.status !== "open")
    throw Object.assign(new Error("Failure not found or already resolved."), { status: 404 });
  const waitMin = retryBackoffMinutes(f.attempts);
  const last = f.alertedAt ?? f.createdAt;
  if (Date.now() - last.getTime() < waitMin * 60_000 && f.attempts > 1)
    throw Object.assign(new Error(`Please wait ${waitMin} minutes between retries.`), {
      status: 429,
    });
  if (f.target !== "moodle")
    throw Object.assign(new Error("Only Moodle syncs can be retried from here."), { status: 400 });
  const outcome = await syncMoodleEnrolment(
    f.enrollmentId,
    f.action === "unenrol" ? "unenrol" : "enrol",
  );
  const now = await prisma.enrolmentSyncFailure.findUnique({ where: { id } });
  return { outcome, status: now?.status ?? "open", attempts: now?.attempts ?? f.attempts };
}
