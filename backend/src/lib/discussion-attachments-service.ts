// A44 COL006 — file attachments on discussion posts: type, size and name checks, a cap per post, and removal by the author or a moderator.
import { prisma } from "./prisma.js";
import { attachmentProblems } from "./a44-col-rules.js";
import { fail, audit, topicCtx, teachesCourse, mustOpenCourse, type Actor } from "./a44-kit.js";
import * as access from "./restricted-discussion-access-service.js";

async function postFacts(postId: string) {
  const p = await prisma.forumPost.findUnique({ where: { id: postId } });
  const m = p ? await prisma.a44PostMeta.findUnique({ where: { postId } }) : null;
  if (!p || !m?.topicId) return fail(404, "Post not found.");
  return { p, topic: await topicCtx(m.topicId) };
}
export async function attach(
  actor: Actor,
  postId: string,
  f: { fileName: string; mimeType: string; bytes: number; url: string },
) {
  const { p, topic } = await postFacts(postId);
  if (p.authorId !== actor.id) fail(403, "You can only attach files to your own posts.");
  if (topic.locked) fail(423, "The topic is locked.");
  if (!/^(https:\/\/|\/api\/|\/uploads\/)/.test(f.url))
    fail(400, "Upload the file first, then attach its address.");
  const already = await prisma.a44PostAttachment.count({ where: { postId } });
  const problems = attachmentProblems(f, already);
  if (problems.length) fail(400, problems[0]);
  const a = await prisma.a44PostAttachment.create({
    data: {
      postId,
      uploaderId: actor.id,
      fileName: f.fileName,
      mimeType: f.mimeType,
      bytes: f.bytes,
      url: f.url,
    },
  });
  await audit(actor.id, "col.attachment.add", "A44PostAttachment", a.id, { postId });
  return a;
}
export async function list(actor: Actor, postId: string) {
  const { topic } = await postFacts(postId);
  await mustOpenCourse(actor, topic.courseId);
  if (!(await teachesCourse(actor, topic.courseId))) await access.mustEnter(actor, topic.id);
  return prisma.a44PostAttachment.findMany({ where: { postId }, orderBy: { createdAt: "asc" } });
}
export async function remove(actor: Actor, attachmentId: string) {
  const a = await prisma.a44PostAttachment.findUnique({ where: { id: attachmentId } });
  if (!a) return fail(404, "Attachment not found.");
  const { topic } = await postFacts(a.postId);
  if (a.uploaderId !== actor.id && !(await teachesCourse(actor, topic.courseId)))
    fail(403, "Only the uploader or a moderator can remove this file.");
  await prisma.a44PostAttachment.delete({ where: { id: a.id } });
  await audit(actor.id, "col.attachment.remove", "A44PostAttachment", a.id, { postId: a.postId });
  return { removed: true };
}
export const totalsFor = async (topicId: string) => {
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId },
    select: { postId: true },
    take: 2000,
  });
  const rows = await prisma.a44PostAttachment.findMany({
    where: { postId: { in: metas.map((m) => m.postId) } },
    select: { bytes: true },
  });
  return { files: rows.length, bytes: rows.reduce((s, r) => s + r.bytes, 0) };
};
