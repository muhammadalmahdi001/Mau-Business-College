// A44 COL011 — post reporting: any learner can report a post with a category; severity is worked out from the words and category, one report per person per post, and the reporter can follow the outcome.
import { prisma } from "./prisma.js";
import { reportProblems, severityFor, startLevel } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  topicCtx,
  mustOpenCourse,
  teachesCourse,
  type Actor,
} from "./a44-kit.js";
import * as access from "./restricted-discussion-access-service.js";

export async function report(
  actor: Actor,
  postId: string,
  input: { category: string; detail: string; anonymous?: boolean },
) {
  const p = await prisma.forumPost.findUnique({ where: { id: postId } });
  const m = p ? await prisma.a44PostMeta.findUnique({ where: { postId } }) : null;
  if (!p || !m?.topicId) return fail(404, "Post not found.");
  const t = await topicCtx(m.topicId);
  await mustOpenCourse(actor, t.courseId);
  if (!(await teachesCourse(actor, t.courseId))) await access.mustEnter(actor, t.id);
  if (p.authorId === actor.id) fail(400, "You can't report your own post.");
  const pr = reportProblems(input);
  if (pr.length) fail(400, pr[0]);
  const dup = await prisma.a44CaseReport.findFirst({
    where: { subjectType: "post", subjectId: postId, reporterId: actor.id },
  });
  if (dup) fail(409, "You already reported this post.");
  const severity = severityFor(input.category, input.detail);
  const r = await prisma.a44CaseReport.create({
    data: {
      kind: "post",
      courseId: t.courseId,
      subjectType: "post",
      subjectId: postId,
      reporterId: actor.id,
      anonymousReporter: !!input.anonymous,
      category: input.category,
      severity,
      detail: input.detail.trim(),
      escalationLevel: startLevel(severity),
    },
  });
  await prisma.forumPostFlag.upsert({
    where: { postId_reporterId: { postId, reporterId: actor.id } },
    update: {},
    create: { postId, forumId: t.forumId, reporterId: actor.id, reason: input.category },
  });
  const open = await prisma.a44CaseReport.count({
    where: { subjectType: "post", subjectId: postId, status: { in: ["open", "in_review"] } },
  });
  if (open >= 3 && !m.hidden) {
    await prisma.a44PostMeta.update({
      where: { postId },
      data: { hidden: true, hiddenReason: "Hidden automatically after three reports." },
    });
    await audit(null, "col.post.auto_hide", "ForumPost", postId, { reports: open });
  }
  await notify(
    t.createdById,
    `Post reported in ${t.title}`,
    `${input.category}: ${input.detail.slice(0, 100)}`,
  );
  await audit(actor.id, "col.post.report", "A44CaseReport", r.id, { postId, severity });
  return { id: r.id, severity, status: r.status };
}
export async function mine(actor: Actor) {
  return prisma.a44CaseReport.findMany({
    where: { reporterId: actor.id, kind: "post" },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      category: true,
      severity: true,
      status: true,
      resolution: true,
      createdAt: true,
      resolvedAt: true,
    },
  });
}
export async function resolve(
  actor: Actor,
  reportId: string,
  outcome: "resolved" | "dismissed",
  resolution: string,
) {
  const r = await prisma.a44CaseReport.findUnique({ where: { id: reportId } });
  if (!r || r.kind !== "post" || !r.courseId) return fail(404, "Report not found.");
  if (!(await teachesCourse(actor, r.courseId)))
    fail(403, "Only the course's trainers and moderators can close reports.");
  if (resolution.trim().length < 5) fail(400, "Say what was decided.");
  if (r.status === "resolved" || r.status === "dismissed")
    fail(409, "This report is already closed.");
  const u = await prisma.a44CaseReport.update({
    where: { id: r.id },
    data: { status: outcome, resolution, resolvedById: actor.id, resolvedAt: new Date() },
  });
  await prisma.forumPostFlag.updateMany({
    where: { postId: r.subjectId, status: "open" },
    data: { status: "resolved", resolvedAt: new Date(), resolvedById: actor.id },
  });
  await notify(r.reporterId, "Your report was reviewed", resolution.slice(0, 200));
  await audit(actor.id, "col.report.close", "A44CaseReport", r.id, { outcome });
  return u;
}
export async function forCourse(actor: Actor, courseId: string, status = "open") {
  if (!(await teachesCourse(actor, courseId))) fail(403, "Not allowed.");
  return prisma.a44CaseReport.findMany({
    where: { courseId, kind: "post", status },
    orderBy: [{ severity: "desc" }, { createdAt: "asc" }],
    take: 200,
  });
}
