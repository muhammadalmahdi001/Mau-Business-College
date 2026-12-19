// A46 AI089 — AI-supported alternative explanations: when a learner did not understand an explanation, offers the same topic again in a different style (plain language, analogy, steps, worked example, described diagram, contrast, formal), never repeating a style already shown for that topic, built only from the course material, rejected if too close to an earlier explanation. The learner can say whether it helped.
import * as K from "./a46-ai-kit.js";
import * as consent from "./student-ai-consent-settings-service.js";
import { nextStyle, altExplainPrompt, checkAlternative, EXPLAIN_STYLES } from "./a46-ai2-rules.js";

export async function another(
  actor: K.Actor,
  courseId: string,
  i: { topic: string; preferStyle?: string },
  ask?: K.Ask,
) {
  const topic = i.topic.trim().slice(0, 120);
  if (topic.length < 3) return K.fail(400, "Say which topic to explain again.");
  await K.mustUseLearnerAi(actor, courseId);
  const c = await consent.decide(actor.id, "tutor");
  if (!c.allowed) return K.fail(403, c.message ?? "AI help needs your consent first.");
  const prior = await K.prisma.a46AltExplanation.findMany({
    where: { userId: actor.id, courseId, topic: { equals: topic, mode: "insensitive" } },
    orderBy: { createdAt: "asc" },
    take: 10,
  });
  const style = nextStyle(
    prior.map((p) => p.style),
    i.preferStyle ? [i.preferStyle] : [],
  );
  if (!style)
    return {
      style: null,
      text: null,
      message:
        "You have seen every style of explanation for this topic. Please ask your trainer for help; we can share what did not work.",
    };
  const g = await K.courseSources(actor, courseId, { topic, max: 3, maxChars: 2500 });
  if (!g.sources.length)
    return K.fail(422, "There is no course material on that topic to explain from.");
  const p = altExplainPrompt(
    topic,
    style,
    prior.map((x) => x.text),
    g.sources,
  );
  const out = await K.callModel({
    actor,
    code: "AI089",
    feature: "tutor",
    courseId,
    system: p.system + g.systemSuffix,
    prompt: p.prompt,
    maxTokens: 600,
    contentType: "tutor_explanation",
    ask,
    personalised: true,
    screenInput: topic,
    used: g.sources.length,
    dropped: g.dropped.length,
  });
  const chk = checkAlternative(
    out.text,
    prior.map((x) => x.text),
    g.plain,
  );
  if (!chk.ok)
    return K.fail(
      422,
      `That explanation was not good enough to show (${chk.problems[0]}) Please try again.`,
    );
  const row = await K.prisma.a46AltExplanation.create({
    data: { userId: actor.id, courseId, topic, style, text: out.text.trim() },
  });
  return {
    id: row.id,
    style,
    text: row.text,
    disclosure: out.disclosure,
    stylesLeft: EXPLAIN_STYLES.length - prior.length - 1,
    sources: g.refs.map((r) => r.title),
  };
}
export async function feedback(actor: K.Actor, id: string, helpful: boolean) {
  const r = await K.prisma.a46AltExplanation.findUnique({ where: { id } });
  if (!r || r.userId !== actor.id) return K.fail(404, "Not found.");
  return K.prisma.a46AltExplanation.update({ where: { id }, data: { helpful } });
}
export async function whichStylesHelp(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  const g = await K.prisma.a46AltExplanation.groupBy({
    by: ["style", "helpful"],
    where: { courseId, helpful: { not: null } },
    _count: { _all: true },
  });
  return g.map((x) => ({ style: x.style, helpful: x.helpful, count: x._count._all }));
}
