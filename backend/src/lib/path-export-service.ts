// A42 PATH025 — path export. A path's structure (steps, optional/mandatory, unlock rules) and, for staff who may see them, learner progress, as a table that downloads as csv, pdf or xlsx.
import { prisma } from "./prisma.js";
import { loadPath, stepFacts, learnerFacts, byStep } from "./a42-path-core.js";
import { pathState } from "./a42-path-rules.js";
import { mustViewPath, asTableOf, type Actor } from "./a42-kit.js";
export async function structure(actor: Actor, pathId: string) {
  mustViewPath(actor);
  const p = await loadPath(pathId);
  const sf = stepFacts(p);
  return asTableOf(
    "path-structure",
    `Path: ${p.title}`,
    [
      { key: "order", label: "#" },
      { key: "unit", label: "Unit" },
      { key: "required", label: "Required" },
      { key: "rules", label: "Unlock rules" },
    ],
    p.steps.map((s) => {
      const r = sf.find((x) => x.id === s.id)?.rule;
      const parts = [
        r?.mode === "sequential" ? "in order" : "",
        r?.prerequisiteUnitIds?.length ? `after ${r.prerequisiteUnitIds.length} unit(s)` : "",
        r?.minScore ? `score ${r.minScore}%+` : "",
        r?.releaseAt ? `from ${r.releaseAt.toISOString().slice(0, 10)}` : "",
        r?.minAttendancePct ? `attendance ${r.minAttendancePct}%+` : "",
        r?.competencyIds?.length ? "competency gate" : "",
      ].filter(Boolean);
      return {
        order: s.order,
        unit: `${s.unit.code} ${s.unit.title}`,
        required: s.isOptional ? "Optional" : "Mandatory",
        rules: parts.join("; ") || "Open",
      };
    }),
  );
}
export async function progress(actor: Actor, pathId: string, now = new Date()) {
  mustViewPath(actor);
  const p = await loadPath(pathId);
  const sf = stepFacts(p);
  const studs = await prisma.student.findMany({
    where: { programmeId: p.programmeId, academicStatus: "ACTIVE" },
    select: { id: true, userId: true, fullName: true, studentNumber: true, programmeId: true },
    take: 500,
  });
  const rows = [];
  for (const s of studs) {
    const f = byStep(
      p,
      await learnerFacts(
        s.id,
        s.userId,
        s.programmeId,
        p.steps.map((x) => x.unitId),
        now,
      ),
    );
    const st = pathState(sf, f);
    rows.push({
      studentNumber: s.studentNumber,
      learner: s.fullName,
      progressPct: st.progressPct,
      mandatoryDone: `${st.mandatoryDone}/${st.mandatoryTotal}`,
      locked: st.lockedCount,
      complete: st.complete ? "Yes" : "No",
    });
  }
  return asTableOf(
    "path-progress",
    `Path progress: ${p.title}`,
    [
      { key: "studentNumber", label: "Student no." },
      { key: "learner", label: "Learner" },
      { key: "progressPct", label: "Progress %" },
      { key: "mandatoryDone", label: "Mandatory done" },
      { key: "locked", label: "Locked steps" },
      { key: "complete", label: "Complete" },
    ],
    rows,
    rows.length >= 500 ? "First 500 learners shown." : undefined,
  );
}
