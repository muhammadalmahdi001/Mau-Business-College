// A44 COL013 — restricted discussion access: a topic can be limited to roles, groups, programmes or named people; the check runs on every read and post and the trainer can preview who gets in.
import { prisma } from "./prisma.js";
import { canEnter, restrictionProblems, type Audience } from "./a44-col-rules.js";
import {
  fail,
  audit,
  j,
  topicCtx,
  mustTeachCourse,
  audienceOf,
  enrolledUserIds,
  asArray,
  type Actor,
} from "./a44-kit.js";

export const decide = (restricted: unknown, who: Audience) =>
  canEnter(asArray<string>(restricted), who);
export async function mustEnter(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  const r = canEnter(t.restrictedTo, await audienceOf(actor));
  if (!r.ok) fail(403, r.reason ?? "You can't enter this discussion.");
  return t;
}
export async function set(actor: Actor, topicId: string, entries: string[]) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  const clean = [...new Set(entries.map((e) => e.trim()))];
  const p = restrictionProblems(clean);
  if (p.length) fail(400, p[0]);
  await prisma.a44Topic.update({ where: { id: topicId }, data: { restrictedTo: j(clean) } });
  await audit(actor.id, "col.topic.restrict", "A44Topic", topicId, { entries: clean });
  return { topicId, restrictedTo: clean };
}
/** Who would be let in right now, so a trainer sees the effect before learners complain. */
export async function preview(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  const users = await enrolledUserIds(t.courseId);
  let allowed = 0;
  const blockedSample: string[] = [];
  for (const u of users.slice(0, 500)) {
    const r = canEnter(t.restrictedTo, await audienceOf({ id: u, role: "STUDENT" }));
    if (r.ok) allowed++;
    else if (blockedSample.length < 10) blockedSample.push(u);
  }
  return {
    restrictedTo: t.restrictedTo,
    enrolled: users.length,
    checked: Math.min(users.length, 500),
    allowed,
    blockedSample,
  };
}
export async function check(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  return { topicId, ...canEnter(t.restrictedTo, await audienceOf(actor)) };
}
