// A38 FIL015 — shared course-file storage. A trainer on the course puts files they uploaded into named folders of the course (handouts, past papers, templates) and says whether learners or only trainers see
// them; enrolled learners browse the folders and open files through secure delivery (FIL033) without needing to own them. Removing a share never deletes the file.
import { prisma } from "./prisma.js";
import { audit, fail, teachingCourse } from "./a35-kit.js";
import { canAccessCourseContent } from "./course-access.js";
import { shareProblem } from "./a38-lib-rules.js";
type Actor = { id: string; role: string };
export async function share(
  actor: Actor,
  courseId: string,
  o: { assetId: string; folder: string; title: string; visibility: string },
) {
  await teachingCourse(actor, courseId);
  const bad = shareProblem(o.folder, o.title, o.visibility);
  if (bad) return fail(400, bad);
  const a = await prisma.mediaAsset.findUnique({
    where: { id: o.assetId },
    select: { ownerUserId: true },
  });
  if (!a) return fail(404, "File not found.");
  if (a.ownerUserId !== actor.id && !["SUPER_ADMIN", "QA_OFFICER"].includes(actor.role))
    return fail(403, "You can only share files you uploaded.");
  if (
    await prisma.courseSharedFile.findFirst({
      where: { courseId, assetId: o.assetId, folder: o.folder },
    })
  )
    return fail(409, "Already shared in that folder.");
  const row = await prisma.courseSharedFile.create({
    data: {
      courseId,
      assetId: o.assetId,
      folder: o.folder,
      title: o.title.trim(),
      visibility: o.visibility,
      sharedById: actor.id,
    },
  });
  await audit(actor.id, "COURSE_FILE_SHARED", "CourseSharedFile", row.id, {
    courseId,
    folder: o.folder,
  });
  return row;
}
export async function unshare(actor: Actor, id: string) {
  const r = await prisma.courseSharedFile.findUnique({ where: { id } });
  if (!r) return fail(404, "Not found.");
  await teachingCourse(actor, r.courseId);
  await prisma.courseSharedFile.delete({ where: { id } });
  await audit(actor.id, "COURSE_FILE_UNSHARED", "CourseSharedFile", id);
  return { removed: id };
}
export async function browse(actor: Actor, courseId: string, folder?: string) {
  if (!(await canAccessCourseContent(actor as never, courseId).catch(() => false)))
    return fail(403, "You don't have access to this course.");
  const staff = ["TRAINER", "SUPER_ADMIN", "QA_OFFICER"].includes(actor.role);
  const rows = await prisma.courseSharedFile.findMany({
    where: {
      courseId,
      ...(folder ? { folder } : {}),
      ...(staff ? {} : { visibility: "students" }),
    },
    orderBy: [{ folder: "asc" }, { title: "asc" }],
    take: 500,
  });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: rows.map((r) => r.assetId) } },
    select: { id: true, mimeType: true, sizeBytes: true, originalName: true },
    take: 500,
  });
  const folders = new Map<string, typeof rows>();
  for (const r of rows) folders.set(r.folder, [...(folders.get(r.folder) ?? []), r]);
  return [...folders.entries()].map(([name, files]) => ({
    folder: name,
    files: files.map((f) => ({
      id: f.id,
      assetId: f.assetId,
      title: f.title,
      visibility: f.visibility,
      ...(assets.find((a) => a.id === f.assetId) ?? {}),
    })),
  }));
}
