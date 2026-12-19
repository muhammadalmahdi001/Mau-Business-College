// A37 DATA004 — cohort import: a cohort is a programme + intake year + study mode with a unique code, capacity and start date.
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
  toDate,
  uniq,
} from "./import-kit-37.js";
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const have = new Set(
    (
      await prisma.cohortGroup.findMany({
        where: { code: { in: uniq(rows.map((r) => r.code)) } },
        select: { code: true },
      })
    ).map((c) => lc(c.code)),
  );
  rows.forEach((r, i) => {
    if (have.has(lc(r.code))) out.set(i + 2, "A cohort with this code already exists");
  });
  return out;
}
export async function commit(actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  const progs = new Map(
    (
      await prisma.programme.findMany({
        where: { slug: { in: uniq(rows.map((x) => x.r.programmeSlug)) } },
        select: { id: true, slug: true },
      })
    ).map((p) => [lc(p.slug), p.id]),
  );
  for (const { line, r } of rows) {
    try {
      const programmeId = progs.get(lc(r.programmeSlug));
      if (!programmeId) throw new Error(`Programme ${r.programmeSlug} not found`);
      const c = await prisma.cohortGroup.create({
        data: {
          code: r.code.trim(),
          programmeId,
          intake: r.intake,
          studyMode: (r.studyMode || "FULL_TIME").toUpperCase(),
          capacity: r.capacity ? Number(r.capacity) : null,
          startsOn: r.startsOn ? toDate(r.startsOn) : null,
          createdById: actor.id,
        },
      });
      res.createdIds.push({ type: "cohort", id: c.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const cohortImporter: Importer = { existing, commit };
