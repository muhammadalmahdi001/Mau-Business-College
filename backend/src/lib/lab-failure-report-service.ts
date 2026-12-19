// A37 SIM017 — simulation failure reporting. A learner can report a problem from the lab page or the return screen (cannot open, stuck, lost work, wrong result, slow, other); lab-side failures create a
// report automatically. Each report gets a priority and a response target (high 24 h, normal 72 h), is routed to ICT, and moves open → triaged → resolved with a resolution note the learner can read.
// Lost-work and wrong-result reports also notify the unit's trainer. Overdue reports raise an integration alert (SIM028).
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import {
  autoCategory,
  failureOverdue,
  failurePriority,
  failureProblem,
  failureTransition,
} from "./a37-sim-rules.js";
import { record } from "./lab-access-audit-service.js";
const STAFF = ["ICT_ADMIN", "SUPER_ADMIN", "TRAINER", "QA_OFFICER"];
export async function createReport(
  actor: { id: string },
  r: { launchId?: string; category: string; description: string },
  auto = false,
) {
  const bad = failureProblem(r);
  if (bad) return fail(400, bad);
  const launch = r.launchId
    ? await prisma.labLaunch.findFirst({ where: { id: r.launchId, userId: actor.id } })
    : null;
  if (r.launchId && !launch) return fail(404, "That lab visit is not yours.");
  const priority = failurePriority(r.category),
    row = await prisma.labFailureReport.create({
      data: {
        reporterId: actor.id,
        launchId: launch?.id ?? null,
        unitId: launch?.unitId ?? null,
        labCode: launch?.labCode ?? null,
        category: r.category,
        description: r.description.trim(),
        priority,
        auto,
      },
    });
  for (const u of await activeUsersWithRole("ICT_ADMIN", 3))
    await notify(
      u,
      `Lab problem reported (${r.category.replace(/_/g, " ")})`,
      r.description.slice(0, 140),
    );
  if (["lost_work", "wrong_result"].includes(r.category) && launch?.unitId) {
    const c = await prisma.course.findFirst({
      where: { unitId: launch.unitId },
      select: { trainer: { select: { userId: true } } },
    });
    if (c?.trainer?.userId)
      await notify(
        c.trainer.userId,
        "A learner reported a lab problem",
        r.description.slice(0, 140),
      );
  }
  return {
    id: row.id,
    priority,
    message: "Thank you. The ICT team will look at this and update you here.",
  };
}
export async function fromFailure(launchId: string, code: string) {
  const l = await prisma.labLaunch.findUnique({ where: { id: launchId } });
  if (!l) return null;
  const category = autoCategory(code),
    row = await prisma.labFailureReport.create({
      data: {
        reporterId: l.userId,
        launchId,
        unitId: l.unitId,
        labCode: l.labCode,
        category,
        description: `Automatic report: ${code}`,
        priority: failurePriority(category),
        auto: true,
      },
    });
  return row.id;
}
export const mine = (actor: { id: string }) =>
  prisma.labFailureReport.findMany({
    where: { reporterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, category: true, status: true, resolution: true, createdAt: true },
  });
export async function queue(actor: { role: string }, status = "open", now = new Date()) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.labFailureReport.findMany({
    where: status === "all" ? {} : { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return rows.map((r) => ({ ...r, overdue: failureOverdue(r, now) }));
}
export async function move(
  actor: { id: string; role: string },
  id: string,
  to: string,
  resolution?: string,
  now = new Date(),
) {
  if (!["ICT_ADMIN", "SUPER_ADMIN"].includes(actor.role))
    return fail(403, "Only the ICT team can work on lab problems.");
  const r =
    (await prisma.labFailureReport.findUnique({ where: { id } })) ?? fail(404, "Report not found.");
  const bad = failureTransition(r.status, to);
  if (bad) return fail(409, bad);
  if (to === "resolved" && (resolution ?? "").trim().length < 10)
    return fail(400, "Tell the learner what was done (10+ characters).");
  await prisma.labFailureReport.update({
    where: { id },
    data: {
      status: to,
      assignedToId: actor.id,
      ...(to === "resolved" ? { resolution: resolution!.trim(), resolvedAt: now } : {}),
    },
  });
  await record({ userId: actor.id, role: actor.role, action: "view_failure", ref: id });
  if (to === "resolved")
    await notify(r.reporterId, "Your lab problem was resolved", resolution!.trim().slice(0, 200));
  await audit(actor.id, `LAB_FAILURE_${to.toUpperCase()}`, "LabFailureReport", id);
  return { id, status: to };
}
