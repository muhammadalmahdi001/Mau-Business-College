// A36 LIB015 — citation-style configuration: the college picks a default style (APA, MLA, Harvard) and a course can override it; citations and bibliographies are produced in the configured style when none is asked for.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { pickStyle, styleProblem } from "./a36-lib-rules.js";
import { isStaff, resourceOf, type Actor } from "./library-policy-core.js";
import { cite } from "./library-citation.js";
import { teachingCourse } from "./a35-kit.js";
export async function setCitationStyle(actor: Actor, style: string, courseId?: string | null) {
  const bad = styleProblem(style);
  if (bad) return fail(400, bad);
  if (courseId) await teachingCourse(actor, courseId);
  else if (!isStaff(actor.role))
    return fail(403, "Only library staff can set the college default.");
  const scope = courseId ? "course" : "college";
  const cur = await prisma.libraryCitationConfig.findFirst({
    where: { scope, scopeId: courseId ?? null },
  });
  const row = cur
    ? await prisma.libraryCitationConfig.update({
        where: { id: cur.id },
        data: { style, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.libraryCitationConfig.create({
        data: { scope, scopeId: courseId ?? null, style, updatedById: actor.id },
      });
  await audit(actor.id, "LIBRARY_CITATION_STYLE_SET", "LibraryCitationConfig", row.id, {
    style,
    courseId,
  });
  return row;
}
export const styleFor = async (courseId?: string | null) =>
  pickStyle(await prisma.libraryCitationConfig.findMany({ take: 500 }), courseId);
export async function citeResource(resourceId: string, courseId?: string | null, style?: string) {
  const r = await resourceOf(resourceId);
  const s = style ?? (await styleFor(courseId));
  const bad = styleProblem(s);
  if (bad) return fail(400, bad);
  return { style: s, citation: cite(r as never, s as never) };
}
export const listCitationConfig = () =>
  prisma.libraryCitationConfig.findMany({ orderBy: { updatedAt: "desc" }, take: 200 });
