// A37 DATA011 — competency-record import. The competency must already exist for the learner's programme (imports never invent standards), the learner must be
// in that programme, and a learner has at most one record per competency. A "competent"/"advanced" level without an achievement date takes today's date.
import { prisma } from "./prisma.js";
import {
  type Actor,
  type CommitResult,
  type Importer,
  type Line,
  type Row,
  bad,
  emptyResult,
  lc,
  studentsByNumber,
  toDate,
  uniq,
} from "./import-kit-37.js";
async function lookup(rows: Row[]) {
  const progs = await prisma.programme.findMany({
    where: { slug: { in: uniq(rows.map((r) => r.programmeSlug)) } },
    select: { id: true, slug: true },
  });
  const comps = await prisma.competency.findMany({
    where: { programmeId: { in: progs.map((p) => p.id) } },
    select: { id: true, name: true, programmeId: true },
  });
  const pid = new Map(progs.map((p) => [lc(p.slug), p.id]));
  return { pid, comp: new Map(comps.map((c) => [`${c.programmeId}|${lc(c.name)}`, c.id])) };
}
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const sts = await studentsByNumber(rows.map((r) => r.studentNumber)),
    { pid, comp } = await lookup(rows);
  const have = new Set(
    (
      await prisma.competencyRecord.findMany({
        where: { studentId: { in: [...sts.values()].map((s) => s.id) } },
        select: { studentId: true, competencyId: true },
      })
    ).map((c) => `${c.studentId}|${c.competencyId}`),
  );
  rows.forEach((r, i) => {
    const s = sts.get(lc(r.studentNumber)),
      p = pid.get(lc(r.programmeSlug)),
      c = p ? comp.get(`${p}|${lc(r.competencyName)}`) : undefined;
    if (s && c && have.has(`${s.id}|${c}`))
      out.set(i + 2, "This learner already has a record for the competency");
  });
  return out;
}
export async function commit(_actor: Actor, rows: Line[], now = new Date()): Promise<CommitResult> {
  const res = emptyResult();
  const sts = await studentsByNumber(rows.map((x) => x.r.studentNumber)),
    { pid, comp } = await lookup(rows.map((x) => x.r));
  for (const { line, r } of rows) {
    try {
      const s = sts.get(lc(r.studentNumber));
      if (!s) throw new Error(`Student ${r.studentNumber} not found`);
      const p = pid.get(lc(r.programmeSlug));
      if (!p) throw new Error(`Programme ${r.programmeSlug} not found`);
      if (s.programmeId !== p) throw new Error("The learner is not in this programme");
      const competencyId = comp.get(`${p}|${lc(r.competencyName)}`);
      if (!competencyId)
        throw new Error(`Competency "${r.competencyName}" does not exist for the programme`);
      const level = (r.level || "developing").toLowerCase();
      const rec = await prisma.competencyRecord.create({
        data: {
          studentId: s.id,
          competencyId,
          level,
          evidenceSummary: r.evidenceSummary || null,
          achievedAt: r.achievedAt ? toDate(r.achievedAt) : level === "developing" ? null : now,
        },
      });
      res.createdIds.push({ type: "competencyRecord", id: rec.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const competencyImporter: Importer = { existing, commit };
