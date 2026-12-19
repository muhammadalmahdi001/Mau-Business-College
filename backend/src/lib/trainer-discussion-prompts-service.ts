// A44 COL003 — trainer-created discussion prompts: quality hints before publishing, templates, reposting last term's prompt, and each learner's own response status.
import { prisma } from "./prisma.js";
import { promptQuality } from "./a44-col-rules.js";
import { fail, mustTeachCourse, mustOpenCourse, teachesCourse, j, type Actor } from "./a44-kit.js";
import * as topics from "./topic-discussion-spaces-service.js";

export const TEMPLATES = [
  {
    key: "compare",
    title: "Compare two approaches",
    prompt:
      "Compare two approaches covered this week. Explain at least one strength and one weakness of each, in about 150 words, and reply to at least two peers by the due date.",
  },
  {
    key: "case",
    title: "Case discussion",
    prompt:
      "Read the case study. Discuss what you would do first and why, using at least one concept from the unit. Write no more than 200 words and respond to one peer's decision.",
  },
  {
    key: "reflect",
    title: "Reflect on practice",
    prompt:
      "Reflect on a time you applied this skill. Describe what happened, what you would change, and what you learned, in at least 120 words. Reply to one peer with a question.",
  },
];
export const check = (prompt: string) => promptQuality(prompt);
export async function publish(
  actor: Actor,
  courseId: string,
  input: {
    title: string;
    prompt: string;
    dueAt?: Date | null;
    graded?: boolean;
    gradeMax?: number;
    allowWeak?: boolean;
  },
) {
  await mustTeachCourse(actor, courseId);
  const q = promptQuality(input.prompt);
  if (q.score < 50 && !input.allowWeak)
    fail(422, `This prompt is too vague (${q.score}/100). ${q.hints.join(" ")}`);
  const t = await topics.createTopic(actor, courseId, {
    title: input.title,
    kind: "prompt",
    prompt: input.prompt,
    dueAt: input.dueAt ?? null,
    graded: input.graded,
    gradeMax: input.gradeMax,
    pinned: true,
  });
  return { topicId: t.id, quality: q };
}
export async function repost(actor: Actor, topicId: string, courseId: string, dueAt: Date | null) {
  await mustTeachCourse(actor, courseId);
  const old = await prisma.a44Topic.findUnique({ where: { id: topicId } });
  if (!old || old.kind !== "prompt" || !old.prompt) return fail(404, "That prompt was not found.");
  const t = await topics.createTopic(actor, courseId, {
    title: old.title,
    kind: "prompt",
    prompt: old.prompt,
    dueAt,
    graded: old.graded,
    gradeMax: old.gradeMax,
    pinned: true,
  });
  await prisma.a44Topic.update({ where: { id: t.id }, data: { rubric: j(old.rubric) } });
  return { topicId: t.id };
}
/** For a learner: every prompt in the course with what they have done so far. */
export async function mine(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const list = await prisma.a44Topic.findMany({
    where: { courseId, kind: "prompt", archivedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const staff = await teachesCourse(actor, courseId);
  if (staff)
    return list.map((t) => ({
      id: t.id,
      title: t.title,
      dueAt: t.dueAt,
      quality: promptQuality(t.prompt ?? "").score,
    }));
  const out = [];
  for (const t of list) {
    const metas = await prisma.a44PostMeta.findMany({
      where: { topicId: t.id },
      select: { postId: true },
      take: 2000,
    });
    const mine = await prisma.forumPost.findMany({
      where: { id: { in: metas.map((m) => m.postId) }, authorId: actor.id },
      select: { parentId: true },
    });
    const posts = mine.filter((p) => !p.parentId).length,
      replies = mine.length - posts;
    out.push({
      id: t.id,
      title: t.title,
      prompt: t.prompt,
      dueAt: t.dueAt,
      posted: posts,
      replied: replies,
      status: posts === 0 ? (t.dueAt && t.dueAt < new Date() ? "missed" : "to do") : "posted",
    });
  }
  return out;
}
