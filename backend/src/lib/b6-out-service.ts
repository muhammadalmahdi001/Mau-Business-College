// B6 ATT-016 placement outcome reports: per programme, intake and employer, from completion confirmations, logbooks and feedback. Groups under five are hidden. Employers never see this.
import { prisma } from "./prisma.js";
import { audit, fail, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import { ATT_READ } from "./b6-agr-service.js";
import * as R from "./b6-out-rules.js";

const DIM = ["punctuality", "initiative", "technical", "teamwork", "communication", "safety"];
async function rows(from: Date | null, to: Date | null): Promise<R.Row[]> {
  const pls = await prisma.attachmentPlacement.findMany({
    where: {
      ...(from ? { startDate: { gte: from } } : {}),
      ...(to ? { endDate: { lte: to } } : {}),
    },
    include: {
      student: { select: { intake: true, programme: { select: { name: true } } } },
      employer: { select: { name: true } },
      logbookEntries: { select: { supervisorSignOff: true } },
    },
    take: 3000,
  });
  const ids = pls.map((p) => p.id);
  const [conf, fb] = await Promise.all([
    prisma.b6CompletionConfirmation.findMany({
      where: { placementId: { in: ids }, status: "accepted" },
    }),
    prisma.b6SupervisorFeedback.findMany({ where: { placementId: { in: ids } } }),
  ]);
  const cm = new Map(conf.map((c) => [c.placementId, c]));
  const fm = new Map<string, number[]>();
  for (const f of fb) {
    const r = f.ratings as Record<string, number>;
    const v = DIM.map((d) => r[d]).filter((x) => typeof x === "number");
    if (v.length)
      fm.set(f.placementId, [
        ...(fm.get(f.placementId) ?? []),
        v.reduce((a, b) => a + b, 0) / v.length,
      ]);
  }
  return pls.map((p) => {
    const c = cm.get(p.id);
    const comps = (c?.competencies as { level: string }[] | undefined) ?? [];
    const f = fm.get(p.id);
    return {
      programme: p.student.programme.name,
      intake: p.student.intake,
      employer: p.employer.name,
      status: p.status,
      hours: c?.hoursCompleted ?? null,
      daysAbsent: c?.daysAbsent ?? null,
      outcome: c?.outcome ?? null,
      feedbackMean: f ? f.reduce((a, b) => a + b, 0) / f.length : null,
      weeksSubmitted: p.logbookEntries.length,
      weeksSigned: p.logbookEntries.filter((e) => e.supervisorSignOff).length,
      weeksTotal: 0,
      competent: comps.filter((x) => x.level === "competent").length,
      competencies: comps.length,
    };
  });
}
export async function report(actor: Actor, from: Date | null, to: Date | null) {
  may(ATT_READ, actor, "Outcome reports are for the attachment office and senior staff.");
  if (from && to && to <= from) fail(400, "The end date must be after the start date.");
  const rs = await rows(from, to);
  await audit(actor, "OUTCOME_REPORT_VIEWED", "AttachmentPlacement", actor.id, { n: rs.length });
  return {
    headline: R.headline(rs),
    byProgramme: R.group(rs, (r) => r.programme),
    byIntake: R.group(rs, (r) => r.intake),
    byEmployer: R.group(rs, (r) => r.employer),
    minCell: R.MIN_CELL,
    note: `Groups with fewer than ${R.MIN_CELL} placements are hidden so no trainee or employer can be identified. Completion figures use accepted employer confirmations only.`,
  };
}
export async function csv(actor: Actor, from: Date | null, to: Date | null) {
  may(ATT_READ, actor, "Outcome reports are for the attachment office and senior staff.");
  const rs = await rows(from, to);
  await audit(actor, "OUTCOME_REPORT_EXPORTED", "AttachmentPlacement", actor.id, { n: rs.length });
  const g = [
    ["Programme", R.group(rs, (r) => r.programme)],
    ["Intake", R.group(rs, (r) => r.intake)],
    ["Employer", R.group(rs, (r) => r.employer)],
  ] as const;
  const out: (string | number | null)[][] = [];
  for (const [kind, gs] of g)
    for (const x of gs)
      out.push(
        x.hidden
          ? [kind, x.key, x.n, "hidden", "", "", "", "", "", ""]
          : [
              kind,
              x.key,
              x.n,
              "",
              x.completedPct,
              x.concernsPct,
              x.avgHours,
              x.avgAbsent,
              x.avgFeedback,
              x.signOffPct,
            ],
      );
  return R.toCsv(
    [
      "Group",
      "Name",
      "Placements",
      "Note",
      "Completed %",
      "With concerns %",
      "Avg hours",
      "Avg days absent",
      "Avg supervisor rating",
      "Logbook sign-off %",
    ],
    out,
  );
}
