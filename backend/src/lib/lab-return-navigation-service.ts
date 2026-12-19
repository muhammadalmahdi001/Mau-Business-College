// A37 SIM029 — launch and return navigation. The return path chosen at launch must be a page inside the portal (no scheme, no //, no ..; /student, /trainer or /lab only), so the lab can never bounce a
// learner to an outside address. When the lab sends the learner back (GET /lab/return?state=…&status=…) the one-time state identifies the visit; the status is only a hint (completed / failed /
// exited) and never used for marks. The visit is closed, the access trail updated, and the learner lands on the page they started from with a short banner. An unknown or reused state returns to the dashboard.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { returnDestination, returnProblem, safeReturn } from "./a37-sim-rules.js";
import { record } from "./lab-access-audit-service.js";
import { createReport } from "./lab-failure-report-service.js";
export async function complete(
  actor: { id: string; role: string },
  state: string,
  status: string,
  ip?: string | null,
  now = new Date(),
) {
  const hint = ["completed", "failed", "exited"].includes(status) ? status : "exited";
  const l = await prisma.labLaunch.findUnique({ where: { state } });
  if (!l || l.userId !== actor.id)
    return { path: "/student/dashboard", banner: "Welcome back.", known: false };
  const bad = returnProblem(l, now);
  if (bad) return { path: safeReturn(l.returnPath), banner: bad, known: true };
  const claimed = await prisma.labLaunch.updateMany({
    where: { id: l.id, returnedAt: null },
    data: {
      returnedAt: now,
      status: hint === "failed" ? "failed" : "returned",
      returnStatus: hint,
      lastActivityAt: now,
      ...(hint === "failed" ? { failureCode: "lab_reported_failure" } : {}),
    },
  });
  if (!claimed.count)
    return {
      path: safeReturn(l.returnPath),
      banner: "This lab visit was already closed.",
      known: true,
    };
  await record({
    userId: actor.id,
    role: actor.role,
    action: "return",
    labCode: l.labCode,
    unitId: l.unitId,
    studentId: l.studentId,
    ref: hint,
    ip,
  });
  if (hint === "failed")
    await createReport(
      { id: actor.id },
      {
        launchId: l.id,
        category: "stuck",
        description: "The lab reported a problem when this visit ended.",
      },
      true,
    ).catch(() => undefined);
  return { ...returnDestination(l, hint), known: true, launchId: l.id };
}
export async function destinationFor(actor: { id: string }, launchId: string) {
  const l =
    (await prisma.labLaunch.findFirst({ where: { id: launchId, userId: actor.id } })) ??
    fail(404, "Lab visit not found.");
  return { path: safeReturn(l.returnPath), status: l.status };
}
