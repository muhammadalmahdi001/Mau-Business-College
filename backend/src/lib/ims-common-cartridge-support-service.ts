// A46 INTG033 — IMS Common Cartridge support: a cartridge (1.3, or earlier with the same manifest shape) is read and its modules, web content and web links become unpublished lessons awaiting the normal lesson review (scripts and event handlers are stripped, links must be public https, unsupported resource types are listed); a course's published lessons are exported as a cartridge. Packages are size-limited and unsafe paths are refused.
import { prisma } from "./prisma.js";
import { fail, audit, mustTeachCourse, mustBeRole, j, type Actor } from "./a44-kit.js";
import { readCommonCartridge, buildCommonCartridge, type CcModule } from "./a46-intg-rules.js";

export async function importCartridge(
  actor: Actor,
  courseId: string,
  zip: Buffer,
  opts: { dryRun?: boolean } = {},
) {
  await mustTeachCourse(actor, courseId);
  if (zip.length > 30 * 1024 * 1024) return fail(413, "The cartridge is over 30 MB.");
  const r = readCommonCartridge(zip);
  if (r.problems.length) {
    await prisma.a46PackageJob.create({
      data: {
        kind: "cc",
        direction: "import",
        courseId,
        userId: actor.id,
        status: "failed",
        counts: j({}),
        problems: j(r.problems),
      },
    });
    return fail(422, r.problems.join(" "));
  }
  let modules = 0,
    lessons = 0;
  if (!opts.dryRun) {
    const maxOrder =
      (await prisma.courseModule.aggregate({ where: { courseId }, _max: { order: true } }))._max
        .order ?? 0;
    for (const [mi, m] of r.modules.entries()) {
      const mod = await prisma.courseModule.create({
        data: { courseId, title: m.title.slice(0, 160), order: maxOrder + mi + 1 },
      });
      modules++;
      for (const [li, it] of m.items.entries()) {
        await prisma.lesson.create({
          data: {
            moduleId: mod.id,
            title: it.title.slice(0, 160),
            order: li + 1,
            contentType: "reading",
            contentBody: it.html ?? null,
            contentUrl: it.url ?? null,
            isPublished: false,
            approvalStatus: "pending_review",
          },
        });
        lessons++;
      }
    }
  }
  const job = await prisma.a46PackageJob.create({
    data: {
      kind: "cc",
      direction: "import",
      courseId,
      userId: actor.id,
      counts: j({
        modules: r.modules.length,
        items: r.modules.reduce((s, m) => s + m.items.length, 0),
        created: { modules, lessons },
        dryRun: !!opts.dryRun,
      }),
      problems: j(r.skipped),
    },
  });
  await audit(actor.id, "cc.import", "A46PackageJob", job.id, { lessons });
  return {
    jobId: job.id,
    title: r.title,
    modulesFound: r.modules.length,
    lessonsCreated: lessons,
    skipped: r.skipped,
    dryRun: !!opts.dryRun,
    note: "Imported lessons are unpublished and wait for lesson review.",
  };
}
export async function exportCartridge(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: { title: true } });
  if (!c) return fail(404, "Course not found.");
  const mods = await prisma.courseModule.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    include: {
      lessons: {
        where: { isPublished: true, approvalStatus: "approved" },
        orderBy: { order: "asc" },
        select: { title: true, contentBody: true, contentUrl: true, contentType: true },
      },
    },
    take: 200,
  });
  const modules: CcModule[] = mods
    .map((m) => ({
      title: m.title,
      items: m.lessons
        .filter((l) => l.contentBody || (l.contentUrl && /^https:\/\//.test(l.contentUrl)))
        .map((l) =>
          l.contentBody
            ? {
                title: l.title,
                html: `<div>${l.contentBody.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br/>")}</div>`,
              }
            : { title: l.title, url: l.contentUrl! },
        ),
    }))
    .filter((m) => m.items.length);
  if (!modules.length) return fail(404, "There are no published lessons to export.");
  const buf = buildCommonCartridge(c.title, modules);
  const job = await prisma.a46PackageJob.create({
    data: {
      kind: "cc",
      direction: "export",
      courseId,
      userId: actor.id,
      counts: j({
        modules: modules.length,
        lessons: modules.reduce((s, m) => s + m.items.length, 0),
        bytes: buf.length,
      }),
      problems: j([]),
    },
  });
  return {
    jobId: job.id,
    filename: `cartridge-${job.id.slice(-6)}.imscc`,
    modules: modules.length,
    base64: buf.toString("base64"),
  };
}
export async function jobs(actor: Actor) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "ICT_ADMIN", "TRAINER", "PROGRAMME_COORDINATOR", "QA_OFFICER"],
    "Not for your role.",
  );
  return prisma.a46PackageJob.findMany({
    where: { kind: "cc", ...(actor.role === "TRAINER" ? { userId: actor.id } : {}) },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
