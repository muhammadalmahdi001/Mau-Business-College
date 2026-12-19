// B3 DIR-003 and DIR-004 — programme delivery and retention for the Principal, as aggregates. No student is named.
import { prisma } from "./prisma.js";
import { assertExec, audit, type Actor } from "./exec-common.js";
import {
  deliveryLines,
  guardCell,
  retentionByIntake,
  type EnrolFact,
  type StudentFact,
} from "./exec-delivery-rules.js";

async function load() {
  const students = await prisma.student.findMany({
    select: { programmeId: true, intake: true, academicStatus: true },
    take: 100000,
  });
  const enrols = await prisma.enrollment.findMany({
    select: { status: true, student: { select: { programmeId: true } } },
    take: 300000,
  });
  const programmes = await prisma.programme.findMany({ select: { id: true, name: true } });
  const sf: StudentFact[] = students.map((s) => ({
    programmeId: s.programmeId,
    intake: s.intake,
    status: s.academicStatus,
  }));
  const ef: EnrolFact[] = enrols.map((e) => ({
    programmeId: e.student.programmeId,
    status: e.status,
  }));
  return { sf, ef, names: new Map(programmes.map((p) => [p.id, p.name])) };
}

export async function delivery(actor: Actor) {
  assertExec(actor);
  const { sf, ef, names } = await load();
  const lines = deliveryLines(sf, ef, names);
  return {
    totals: {
      programmes: lines.length,
      active: lines.reduce((a, l) => a + l.active, 0),
      graduated: lines.reduce((a, l) => a + l.graduated, 0),
      flagged: lines.filter((l) => l.flag).length,
    },
    lines: lines.map((l) => ({
      ...l,
      graduated: guardCell(l.graduated),
      left: guardCell(l.left),
      unitsWithdrawn: l.unitsWithdrawn,
    })),
    truncated: ef.length >= 300000,
  };
}

export async function retention(actor: Actor, programmeId?: string) {
  assertExec(actor);
  const { sf, names } = await load();
  const lines = retentionByIntake(sf, programmeId);
  await audit(actor, "RETENTION_VIEWED", "GovRetention", programmeId ?? "all");
  return {
    programmeName: programmeId ? (names.get(programmeId) ?? "Programme") : "All programmes",
    programmes: [...names.entries()].map(([id, name]) => ({ id, name })),
    lines: lines.map((l) => ({ ...l, left: guardCell(l.left) })),
    overallPct: lines.length
      ? Math.round(
          (lines.reduce((a, l) => a + l.stayed, 0) * 100) /
            Math.max(
              1,
              lines.reduce((a, l) => a + l.students, 0),
            ),
        )
      : 0,
  };
}
