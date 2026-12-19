// A36 LIB030 — resource usefulness ratings. Reads the learners' anonymous feedback answers (A35 FDB004 resource surveys) for each library resource, shows an average only once five people have answered, and lists the lowest-rated resources for librarians and QA to act on.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { lowRated, usefulnessBand } from "./a36-lib-rules.js";
import { isStaff, resourceOf, type Actor } from "./library-policy-core.js";
async function stats(resourceId: string) {
  const s = await prisma.survey.findFirst({
    where: {
      kind: "resource",
      targetType: "library_resource",
      targetId: resourceId,
      isTemplate: false,
    },
  });
  if (!s) return { avg: null as number | null, responses: 0 };
  const a = await prisma.surveyAnswer.aggregate({
    where: { surveyId: s.id, valueNum: { not: null } },
    _avg: { valueNum: true },
    _count: { _all: true },
  });
  const n = await prisma.surveyResponse.count({ where: { surveyId: s.id } });
  return {
    avg: a._avg.valueNum === null ? null : Math.round(a._avg.valueNum * 10) / 10,
    responses: n,
  };
}
export async function usefulnessOf(resourceId: string) {
  const r = await resourceOf(resourceId);
  const s = await stats(resourceId);
  const band = usefulnessBand(s.avg, s.responses);
  return {
    resourceId,
    title: r.title,
    responses: s.responses,
    average: band === "not_enough_data" ? null : s.avg,
    band,
  };
}
export async function lowRatedResources(actor: Actor, take = 100) {
  if (!isStaff(actor.role) && !["QA_OFFICER", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const res = await prisma.libraryResource.findMany({
    select: { id: true, title: true },
    take: 500,
  });
  const rows = [];
  for (const r of res) {
    const s = await stats(r.id);
    rows.push({ resourceId: r.id, title: r.title, ...s });
  }
  return lowRated(rows).slice(0, take);
}
