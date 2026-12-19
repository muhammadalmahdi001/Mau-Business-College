// B7 CNL-009 restricted case statistics (counts only, small numbers hidden) and CNL-010 the wellbeing report pack built from them.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean } from "./b6-util.js";
import * as R from "./b7-cst-rules.js";

export const STATS = ["COUNSELLOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"] as const;
const WRITE = ["COUNSELLOR"] as const;
const SIGN = ["PRINCIPAL", "DEPUTY_PRINCIPAL"] as const;

export async function figures(from: Date, to: Date) {
  const reqs = await prisma.counsellingRequest.findMany({
    where: { createdAt: { gte: from, lte: to } },
    select: {
      id: true,
      studentId: true,
      status: true,
      preferredMode: true,
      createdAt: true,
      scheduledAt: true,
      referredTo: true,
    },
  });
  const closures = await prisma.b7CaseClosure.findMany({
    where: { closedAt: { gte: from, lte: to } },
    select: { reason: true, sampled: true, reviewOutcome: true },
  });
  const plans = await prisma.b7SupportPlan.findMany({
    where: { createdAt: { gte: from, lte: to } },
    select: { status: true },
  });
  const views = await prisma.wellbeingResourceView.findMany({
    where: { createdAt: { gte: from, lte: to } },
    select: { helpful: true, resourceId: true },
  });
  const stuIds = [...new Set(reqs.map((r) => r.studentId))];
  const stu = await prisma.student.findMany({
    where: { id: { in: stuIds } },
    select: { id: true, programme: { select: { name: true } } },
  } as never);
  const progOf = new Map(
    (stu as never as { id: string; programme: { name: string } }[]).map((s) => [
      s.id,
      s.programme?.name ?? "Unknown",
    ]),
  );
  const monthLabels = R.months(from, to);
  const byMonth = R.suppress(
    R.count(reqs, (r) => R.monthKey(r.createdAt), monthLabels),
    true,
  );
  const byStatus = R.suppress(
    R.count(reqs, (r) => r.status, ["requested", "scheduled", "completed", "referred"]),
    true,
  );
  const byMode = R.suppress(
    R.count(reqs, (r) => r.preferredMode, ["video_call", "phone", "in_app_chat"]),
    true,
  );
  const progLabels = [...new Set([...progOf.values()])];
  const byProgramme = R.suppress(
    R.count(reqs, (r) => progOf.get(r.studentId) ?? "Unknown", progLabels),
    true,
  );
  const byReason = R.suppress(
    R.count(closures, (c) => c.reason, R.suppressLabels()),
    true,
  );
  const wait = reqs
    .filter((r) => r.scheduledAt)
    .map((r) => (r.scheduledAt!.getTime() - r.createdAt.getTime()) / 86_400_000);
  const helpfulAnswers = views.filter((v) => v.helpful !== null);
  return {
    total: R.totalOrNull(R.count(reqs, () => "all", ["all"])),
    uniqueStudents: stuIds.length > 0 && stuIds.length < R.MIN_CELL ? null : stuIds.length,
    byMonth,
    byStatus,
    byMode,
    byProgramme,
    closedByReason: byReason,
    medianWaitDays: R.medianDays(wait),
    plans: {
      total: plans.length > 0 && plans.length < R.MIN_CELL ? null : plans.length,
      active: R.suppress(
        R.count(plans, (p) => p.status, ["draft", "active", "completed", "ended"]),
        true,
      ),
    },
    resources: {
      views: views.length > 0 && views.length < R.MIN_CELL ? null : views.length,
      helpfulPercent:
        helpfulAnswers.length < R.MIN_CELL
          ? null
          : Math.round(
              (helpfulAnswers.filter((v) => v.helpful).length / helpfulAnswers.length) * 100,
            ),
    },
    note: `Numbers below ${R.MIN_CELL} are hidden. Where hiding one number would let it be worked out from a total, the next smallest is hidden too.`,
  };
}
export async function stats(actor: Actor, fromS?: string, toS?: string) {
  may(STATS, actor, "Case statistics are for counselling and senior staff.");
  const to = toS ? new Date(toS) : new Date();
  const from = fromS ? new Date(fromS) : new Date(to.getTime() - 180 * 86_400_000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
    fail(400, "Those dates are not valid.");
  if (from >= to) fail(400, "The start must be before the end.");
  if (to.getTime() - from.getTime() > 731 * 86_400_000)
    fail(400, "Choose a period of two years or less.");
  await audit(actor, "CST_VIEW", "CounsellingStatistics", "aggregate", {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  });
  return { from, to, ...(await figures(from, to)) };
}

// ---- CNL-010 wellbeing report pack
export async function reports(actor: Actor) {
  may(STATS, actor, "Wellbeing reports are for counselling and senior staff.");
  const rows = await prisma.b7WellbeingReport.findMany({
    orderBy: { periodStart: "desc" },
    take: 40,
  });
  const who = await people(rows.flatMap((r) => [r.generatedById, r.approvedById]));
  return {
    recipients: R.RECIPIENTS,
    canWrite: (WRITE as readonly string[]).includes(actor.role),
    canSign: (SIGN as readonly string[]).includes(actor.role),
    items: rows.map((r) => ({
      id: r.id,
      code: r.code,
      period: r.period,
      status: r.status,
      generatedBy: nameOf(who, r.generatedById),
      approvedBy: r.approvedById ? nameOf(who, r.approvedById) : null,
      recipients: r.recipients,
      issuedAt: r.issuedAt,
      narrative: r.narrative,
      figures: r.figures,
    })),
  };
}
export async function generate(actor: Actor, period: string, narrative: string) {
  may(WRITE, actor, "Only counsellors prepare the report.");
  const p = R.periodOf(period);
  if (!p) fail(400, "Use a period such as 2027-Q1 or 2027-03.");
  if (p.end.getTime() > Date.now()) fail(409, "That period has not finished yet.");
  if (narrative.trim().length < 60)
    fail(
      400,
      "Write a short narrative of at least 60 characters: trends and what is being done, without any individual's details.",
    );
  if (
    await prisma.b7WellbeingReport.findFirst({
      where: { period, status: { in: ["draft", "approved", "issued"] } },
    })
  )
    fail(409, "A report for that period already exists.");
  const f = await figures(p.start, p.end);
  const bad = R.unsafeFigures(f);
  if (bad.length) fail(500, `Report figures were not safe to publish: ${bad.join(", ")}`);
  const code = await nextCode("b7WellbeingReport", "WBR");
  const row = await prisma.b7WellbeingReport.create({
    data: {
      code,
      period,
      periodStart: p.start,
      periodEnd: p.end,
      generatedById: actor.id,
      figures: f as never,
      narrative: clean(narrative),
    },
  });
  await audit(actor, "WBR_GENERATE", "B7WellbeingReport", row.id, { period });
  return { id: row.id, code };
}
export async function approve(actor: Actor, id: string) {
  may(WRITE, actor, "A counsellor other than the author approves the report.");
  const r = await prisma.b7WellbeingReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  if (r.status !== "draft") fail(409, "This report is not a draft.");
  if (r.generatedById === actor.id) fail(403, "The author cannot approve their own report.");
  await prisma.b7WellbeingReport.update({
    where: { id },
    data: { status: "approved", approvedById: actor.id, approvedAt: new Date() },
  });
  await audit(actor, "WBR_APPROVE", "B7WellbeingReport", id);
  return { status: "approved" };
}
export async function issue(actor: Actor, id: string, recipients: string[]) {
  may(WRITE, actor, "Only counsellors issue the report.");
  const r = await prisma.b7WellbeingReport.findUnique({ where: { id } });
  if (!r) fail(404, "Report not found.");
  if (r.status !== "approved") fail(409, "Only an approved report can be issued.");
  if (!recipients.length) fail(400, "Choose who receives it.");
  if (recipients.some((x) => !R.RECIPIENTS.some((y) => y.id === x)))
    fail(400, "Choose recipients from the list.");
  const bad = R.unsafeFigures(r.figures);
  if (bad.length)
    fail(409, "This report contains a small number that must be hidden. Generate it again.");
  await prisma.b7WellbeingReport.update({
    where: { id },
    data: { status: "issued", recipients, issuedAt: new Date() },
  });
  const to = await prisma.user.findMany({
    where: { isActive: true, role: { in: recipients as never[] } },
    select: { id: true },
  });
  await notify(
    to.map((u) => u.id),
    "Wellbeing report available",
    `The wellbeing report for ${r.period} is ready to read.`,
  );
  await audit(actor, "WBR_ISSUE", "B7WellbeingReport", id, { recipients });
  return { status: "issued", notified: to.length };
}
/** Issued reports are readable by the roles they were issued to. */
export async function mineIssued(actor: Actor) {
  const rows = await prisma.b7WellbeingReport.findMany({
    where: { status: "issued", recipients: { has: actor.role } },
    orderBy: { periodStart: "desc" },
    take: 20,
  });
  return {
    items: rows.map((r) => ({
      id: r.id,
      code: r.code,
      period: r.period,
      issuedAt: r.issuedAt,
      narrative: r.narrative,
      figures: r.figures,
    })),
  };
}
