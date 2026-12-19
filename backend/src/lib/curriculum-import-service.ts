// A37 DATA005 — curriculum import: units per programme (code, title, semester, credit hours, learning outcomes). One programme + unit code is unique.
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
  uniq,
} from "./import-kit-37.js";
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const progs = await prisma.programme.findMany({
    where: { slug: { in: uniq(rows.map((r) => r.programmeSlug)) } },
    select: { id: true, slug: true },
  });
  const pid = new Map(progs.map((p) => [lc(p.slug), p.id]));
  const have = await prisma.unit.findMany({
    where: {
      programmeId: { in: progs.map((p) => p.id) },
      code: { in: uniq(rows.map((r) => r.unitCode)) },
    },
    select: { programmeId: true, code: true },
  });
  const keys = new Set(have.map((u) => `${u.programmeId}|${lc(u.code)}`));
  rows.forEach((r, i) => {
    const id = pid.get(lc(r.programmeSlug));
    if (id && keys.has(`${id}|${lc(r.unitCode)}`))
      out.set(i + 2, "This unit code already exists in the programme");
  });
  return out;
}
export async function commit(_actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  const progs = new Map(
    (
      await prisma.programme.findMany({
        where: { slug: { in: uniq(rows.map((x) => x.r.programmeSlug)) } },
        select: { id: true, slug: true, durationSemesters: true },
      })
    ).map((p) => [lc(p.slug), p]),
  );
  for (const { line, r } of rows) {
    try {
      const p = progs.get(lc(r.programmeSlug));
      if (!p) throw new Error(`Programme ${r.programmeSlug} not found`);
      if (Number(r.semester) > p.durationSemesters)
        throw new Error(
          `The programme runs for ${p.durationSemesters} semesters; semester ${r.semester} does not exist`,
        );
      const u = await prisma.unit.create({
        data: {
          programmeId: p.id,
          code: r.unitCode.trim(),
          title: r.title.trim(),
          semester: Number(r.semester),
          creditHours: r.creditHours ? Number(r.creditHours) : 3,
          learningOutcomes: r.outcomes
            ? r.outcomes
                .split("|")
                .map((o) => o.trim())
                .filter(Boolean)
            : [],
        },
      });
      res.createdIds.push({ type: "unit", id: u.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const curriculumImporter: Importer = { existing, commit };
