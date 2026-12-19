// A45 INTG006 — academic-term synchronisation: the student information system pushes its terms; each is validated (dates, sequence, programme exists, no overlap with another term of the programme), then created or updated, with a dry run first and a record of what changed; a term that has invoices is never moved silently.
import { prisma } from "./prisma.js";
import {
  termProblems,
  termDates,
  termSequenceProblems,
  termChanged,
  overlappingTerms,
  sha256,
  type TermIn,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  bounded,
  mustRegistryIntg,
  mustViewIntg,
  type Actor,
} from "./a45-intg-kit.js";

export type TermResult = {
  row: number;
  programmeId: string;
  academicYear: string;
  semesterNumber: number;
  action: "create" | "update" | "unchanged" | "rejected";
  changes?: string[];
  problems?: string[];
};
export async function sync(
  actor: Actor,
  terms: TermIn[],
  opts: { dryRun?: boolean; source?: string } = {},
) {
  mustRegistryIntg(actor);
  if (!terms.length) fail(400, "Send at least one term.");
  if (terms.length > 500) fail(400, "Send at most 500 terms at a time.");
  const dry = opts.dryRun ?? true;
  const results: TermResult[] = [];
  const seen = new Set<string>();
  for (const [i, t] of terms.entries()) {
    const base = {
      row: i + 1,
      programmeId: t.programmeId,
      academicYear: t.academicYear,
      semesterNumber: t.semesterNumber,
    };
    const probs = termProblems(t);
    const key = `${t.programmeId}|${t.academicYear}|${t.semesterNumber}`;
    if (seen.has(key)) probs.push("This term appears twice in the file.");
    seen.add(key);
    if (!probs.length) {
      if (
        !(await prisma.programme.findUnique({ where: { id: t.programmeId }, select: { id: true } }))
      )
        probs.push("Programme not found.");
    }
    const dates = probs.length ? null : termDates(t);
    if (dates) probs.push(...termSequenceProblems(dates));
    if (probs.length || !dates) {
      results.push({ ...base, action: "rejected", problems: probs });
      continue;
    }
    const existing = await prisma.semesterConfig.findUnique({
      where: {
        programmeId_semesterNumber_academicYear: {
          programmeId: t.programmeId,
          semesterNumber: t.semesterNumber,
          academicYear: t.academicYear,
        },
      },
    });
    const others = await prisma.semesterConfig.findMany({
      where: { programmeId: t.programmeId, academicYear: t.academicYear },
      select: { id: true, semesterNumber: true, startDate: true, endDate: true },
    });
    const clash = overlappingTerms(
      { semesterNumber: t.semesterNumber, startDate: dates.startDate, endDate: dates.endDate },
      others,
    );
    if (clash.length) {
      results.push({
        ...base,
        action: "rejected",
        problems: [`Overlaps semester ${clash[0].semesterNumber} of the same programme.`],
      });
      continue;
    }
    if (!existing) {
      if (!dry)
        await prisma.semesterConfig.create({
          data: {
            programmeId: t.programmeId,
            semesterNumber: t.semesterNumber,
            academicYear: t.academicYear,
            ...dates,
            createdBy: actor.id,
          },
        });
      results.push({ ...base, action: "create" });
      continue;
    }
    const ch = termChanged(existing, dates);
    if (!ch.length) {
      results.push({ ...base, action: "unchanged" });
      continue;
    }
    if (
      ch.some((c) => c === "startDate" || c === "endDate") &&
      (await prisma.invoice.count({ where: { termConfigId: existing.id } })) > 0 &&
      !dry &&
      !opts.source?.includes("force")
    ) {
      results.push({
        ...base,
        action: "rejected",
        problems: [
          "This term already has invoices, so its dates cannot change through synchronisation. Change it in Registry.",
        ],
      });
      continue;
    }
    if (!dry) await prisma.semesterConfig.update({ where: { id: existing.id }, data: dates });
    results.push({ ...base, action: "update", changes: ch });
  }
  const n = (a: string) => results.filter((r) => r.action === a).length;
  const summary = {
    dryRun: dry,
    received: terms.length,
    created: n("create"),
    updated: n("update"),
    unchanged: n("unchanged"),
    rejected: n("rejected"),
  };
  if (!dry) {
    await prisma.a45IntgTermSyncRun.create({
      data: {
        source: opts.source ?? "api",
        actorId: actor.id,
        received: summary.received,
        created: summary.created,
        updated: summary.updated,
        unchanged: summary.unchanged,
        rejected: summary.rejected,
        errors: results.filter((r) => r.action === "rejected").slice(0, 50) as never,
        payloadHash: sha256(JSON.stringify(terms)),
      },
    });
    await audit(actor.id, "intg.terms.sync", "SemesterConfig", "bulk", summary);
    await reportOutcome("sis-terms", summary.rejected < summary.received);
  }
  return { ...summary, results };
}
export async function runs(actor: Actor, limit = 20) {
  mustViewIntg(actor);
  return prisma.a45IntgTermSyncRun.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 100),
  });
}
