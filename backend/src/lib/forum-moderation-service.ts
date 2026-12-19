// A34 TRN027 — discussion moderation: hide / unhide a post and lock / unlock a thread with a reason, flags raised by learners and a queue for the trainer. routes/forums.ts shows hidden posts as removed to everyone but staff and the author, and refuses replies to a locked thread.
import { prisma } from "./prisma.js";
import { flagProblem, moderationProblem, postState, visibleBody } from "./a34-trn-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { canAccessCourseContent, canTeachCourse, COURSE_OVERSIGHT_ROLES } from "./course-access.js";

type Actor = { id: string; role: string };
async function postWithCourse(postId: string) {
  const p = await prisma.forumPost.findUnique({
    where: { id: postId },
    include: { forum: { select: { id: true, courseId: true, title: true } } },
  });
  return p ?? fail(404, "Post not found.");
}
const canModerate = async (actor: Actor, courseId: string) =>
  (await canTeachCourse(actor, courseId)) ||
  ["SUPER_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "PRINCIPAL"].includes(
    actor.role,
  );
export async function statesFor(postIds: string[]) {
  const acts = postIds.length
    ? await prisma.forumModerationAction.findMany({
        where: { postId: { in: postIds } },
        select: { postId: true, action: true, createdAt: true },
        take: 5000,
      })
    : [];
  const by = new Map<string, { action: string; createdAt: Date }[]>();
  for (const a of acts) by.set(a.postId, [...(by.get(a.postId) ?? []), a]);
  return new Map(postIds.map((id) => [id, postState(by.get(id) ?? [])]));
}
export const displayBody = visibleBody;
export async function moderate(
  postId: string,
  action: string,
  reason: string | null,
  actor: Actor,
) {
  const p = await postWithCourse(postId);
  if (!(await canModerate(actor, p.forum.courseId)))
    fail(403, "You can't moderate this course's discussion.");
  const state = (await statesFor([postId])).get(postId)!;
  const bad = moderationProblem({ action, state, reason, isRoot: !p.parentId });
  if (bad) fail(409, bad);
  const row = await prisma.forumModerationAction.create({
    data: { forumId: p.forumId, postId, action, reason: reason?.trim() || null, actorId: actor.id },
  });
  if (action === "hide" && p.authorId !== actor.id)
    await notify(
      p.authorId,
      "A post of yours was hidden",
      `${p.forum.title}: ${reason?.trim() ?? ""}`,
    );
  if (action === "hide")
    await prisma.forumPostFlag.updateMany({
      where: { postId, status: "open" },
      data: { status: "actioned", resolvedAt: new Date(), resolvedById: actor.id },
    });
  await audit(actor.id, `FORUM_POST_${action.toUpperCase()}`, "ForumPost", postId, {
    forumId: p.forumId,
    reason,
  });
  return { ...row, state: (await statesFor([postId])).get(postId) };
}
/** Raised by anyone who can read the course discussion; one flag per person per post. */
export async function flagPost(postId: string, reason: string, actor: Actor) {
  const bad = flagProblem(reason);
  if (bad) fail(400, bad);
  const p = await postWithCourse(postId);
  if (!(await canAccessCourseContent(actor, p.forum.courseId))) return fail(404, "Post not found.");
  if (p.authorId === actor.id)
    fail(409, "You can't flag your own post; edit or delete it instead.");
  if (
    await prisma.forumPostFlag.findUnique({
      where: { postId_reporterId: { postId, reporterId: actor.id } },
    })
  )
    fail(409, "You already flagged this post.");
  const row = await prisma.forumPostFlag.create({
    data: { postId, forumId: p.forumId, reporterId: actor.id, reason },
  });
  const trainers = await prisma.course.findUnique({
    where: { id: p.forum.courseId },
    select: { trainer: { select: { userId: true } } },
  });
  if (trainers?.trainer?.userId)
    await notify(
      trainers.trainer.userId,
      "A post was flagged",
      `${p.forum.title}: ${reason.replace("_", " ")}`,
    );
  await audit(actor.id, "FORUM_POST_FLAGGED", "ForumPost", postId, { reason });
  return row;
}
export async function flagQueue(courseId: string, actor: Actor) {
  if (!(await canModerate(actor, courseId)) && !COURSE_OVERSIGHT_ROLES.includes(actor.role))
    fail(403, "You can't see the moderation queue for this course.");
  const fs = await prisma.forum.findMany({ where: { courseId }, select: { id: true } });
  const flags = await prisma.forumPostFlag.findMany({
    where: { status: "open", forumId: { in: fs.map((f) => f.id) } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const posts = await prisma.forumPost.findMany({
    where: { id: { in: flags.map((f) => f.postId) } },
    select: { id: true, body: true, authorId: true },
  });
  const by = new Map(posts.map((p) => [p.id, p]));
  const grouped = new Map<
    string,
    {
      postId: string;
      body: string;
      authorId: string;
      reasons: string[];
      flags: number;
      firstFlaggedAt: Date;
    }
  >();
  for (const f of flags) {
    const p = by.get(f.postId);
    if (!p) continue;
    const g = grouped.get(f.postId) ?? {
      postId: f.postId,
      body: p.body.slice(0, 300),
      authorId: p.authorId,
      reasons: [],
      flags: 0,
      firstFlaggedAt: f.createdAt,
    };
    g.flags++;
    if (!g.reasons.includes(f.reason)) g.reasons.push(f.reason);
    grouped.set(f.postId, g);
  }
  return [...grouped.values()].sort(
    (a, b) => b.flags - a.flags || a.firstFlaggedAt.getTime() - b.firstFlaggedAt.getTime(),
  );
}
export async function dismissFlags(postId: string, actor: Actor) {
  const p = await postWithCourse(postId);
  if (!(await canModerate(actor, p.forum.courseId)))
    fail(403, "You can't moderate this course's discussion.");
  const r = await prisma.forumPostFlag.updateMany({
    where: { postId, status: "open" },
    data: { status: "dismissed", resolvedAt: new Date(), resolvedById: actor.id },
  });
  await audit(actor.id, "FORUM_FLAGS_DISMISSED", "ForumPost", postId, { count: r.count });
  return { dismissed: r.count };
}
/** Used by POST /forums/posts: true when the thread this reply would join is locked. */
export async function threadLockedFor(parentId: string | null | undefined): Promise<boolean> {
  if (!parentId) return false;
  let id: string | null = parentId;
  const chain: string[] = [];
  for (let i = 0; i < 25 && id; i++) {
    chain.push(id);
    const p: { parentId: string | null } | null = await prisma.forumPost.findUnique({
      where: { id },
      select: { parentId: true },
    });
    id = p?.parentId ?? null;
  }
  const st = await statesFor(chain);
  return [...st.values()].some((s) => s.locked);
}
export async function moderationLog(courseId: string, actor: Actor) {
  if (!(await canModerate(actor, courseId)) && !COURSE_OVERSIGHT_ROLES.includes(actor.role))
    fail(403, "You can't see the moderation log for this course.");
  const fs = await prisma.forum.findMany({ where: { courseId }, select: { id: true } });
  return prisma.forumModerationAction.findMany({
    where: { forumId: { in: fs.map((f) => f.id) } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
