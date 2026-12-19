// A41 PORT019 — portfolio archival. A learner (or a coordinator for a finished course) archives a course portfolio: the sections and which items sat in them are stored as a snapshot and the active sections are cleared; items themselves are never deleted. An archive can be restored (sections come back) or read. `archiveCompleted` archives courses a learner completed more than N months ago.
import { prisma } from "./prisma.js";
import { archivable, archiveProblem } from "./a41-port-rules.js";
import { audit, fail, mustBeRole, scopeOf, type Actor } from "./a41-kit.js";
import { studentOfUser } from "./portfolio-kit.js";
async function snapshotOf(studentId: string, courseId: string) {
  const secs = await prisma.portfolioSection.findMany({
      where: { studentId, courseId },
      orderBy: { sortOrder: "asc" },
    }),
    links = await prisma.portfolioSectionItem.findMany({
      where: { sectionId: { in: secs.map((s) => s.id) } },
    });
  return {
    sections: secs.map((s) => ({
      title: s.title,
      sortOrder: s.sortOrder,
      itemIds: links.filter((l) => l.sectionId === s.id).map((l) => l.itemId),
    })),
  };
}
async function archiveFor(studentId: string, courseId: string, reason: string, byId: string) {
  const snap = await snapshotOf(studentId, courseId);
  if (!snap.sections.length) return fail(409, "There is nothing to archive for this course.");
  const n = await prisma.portfolioArchive.count({ where: { studentId } }),
    bad = archiveProblem(reason, n);
  if (bad) return fail(400, bad);
  const row = await prisma.portfolioArchive.create({
    data: { studentId, courseId, snapshot: snap, reason: reason.trim(), archivedById: byId },
  });
  const secs = await prisma.portfolioSection.findMany({
    where: { studentId, courseId },
    select: { id: true },
  });
  await prisma.portfolioSectionItem.deleteMany({
    where: { sectionId: { in: secs.map((s) => s.id) } },
  });
  await prisma.portfolioSection.deleteMany({ where: { studentId, courseId } });
  await audit(byId, "PORTFOLIO_ARCHIVED", "PortfolioArchive", row.id, {
    courseId,
    sections: snap.sections.length,
  });
  return row;
}
export async function archive(actor: Actor, courseId: string, reason: string) {
  const st = await studentOfUser(actor.id);
  return archiveFor(st.id, courseId, reason, actor.id);
}
export async function archiveCompleted(actor: Actor, months = 6, now = new Date()) {
  mustBeRole(actor, ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "REGISTRAR"]);
  const rows = await prisma.enrollment.findMany({
    where: { status: "completed", courseId: { not: null } },
    select: { studentId: true, courseId: true, status: true, createdAt: true },
    take: 2000,
  });
  let archived = 0;
  for (const e of rows) {
    if (!archivable(e, months, now)) continue;
    try {
      await archiveFor(
        e.studentId,
        e.courseId as string,
        `Automatic: course completed more than ${months} months ago`,
        actor.id,
      );
      archived++;
    } catch {
      /* nothing to archive */
    }
  }
  return { archived };
}
export async function list(actor: Actor) {
  const st = await studentOfUser(actor.id);
  return (
    await prisma.portfolioArchive.findMany({
      where: { studentId: st.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
  ).map((a) => ({
    id: a.id,
    courseId: a.courseId,
    reason: a.reason,
    at: a.createdAt,
    restoredAt: a.restoredAt,
    sections: ((a.snapshot as { sections?: unknown[] }).sections ?? []).length,
  }));
}
export async function read(actor: Actor, id: string) {
  const st = await studentOfUser(actor.id),
    a = await prisma.portfolioArchive.findUnique({ where: { id } });
  if (!a || a.studentId !== st.id) return fail(404, "Archive not found.");
  return a;
}
export async function restore(actor: Actor, id: string) {
  const st = await studentOfUser(actor.id),
    a = await prisma.portfolioArchive.findUnique({ where: { id } });
  if (!a || a.studentId !== st.id) return fail(404, "Archive not found.");
  if (a.restoredAt) return fail(409, "Already restored.");
  if (a.courseId && !(await scopeOf(actor)).courseIds.includes(a.courseId))
    return fail(409, "You are no longer enrolled in this course.");
  if (
    a.courseId &&
    (await prisma.portfolioSection.count({ where: { studentId: st.id, courseId: a.courseId } }))
  )
    return fail(409, "This course already has active sections; archive or remove them first.");
  const snap = a.snapshot as {
    sections: { title: string; sortOrder: number; itemIds: string[] }[];
  };
  for (const s of snap.sections) {
    const sec = await prisma.portfolioSection.create({
      data: {
        studentId: st.id,
        courseId: a.courseId as string,
        title: s.title,
        sortOrder: s.sortOrder,
      },
    });
    const live = new Set(
      (
        await prisma.portfolioItem.findMany({
          where: { id: { in: s.itemIds }, studentId: st.id },
          select: { id: true },
        })
      ).map((i) => i.id),
    );
    let o = 0;
    for (const itemId of s.itemIds.filter((i) => live.has(i)))
      await prisma.portfolioSectionItem.create({
        data: { sectionId: sec.id, itemId, sortOrder: o++ },
      });
  }
  await prisma.portfolioArchive.update({ where: { id }, data: { restoredAt: new Date() } });
  await audit(actor.id, "PORTFOLIO_RESTORED", "PortfolioArchive", id, {});
  return { restored: snap.sections.length };
}
