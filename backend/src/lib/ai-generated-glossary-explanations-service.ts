// A46 AI011 — AI-generated glossary explanations: finds the terms a course uses (or takes a list), explains each in plain language from the course material only, flags terms it could not explain, and queues the glossary for approval.
import * as K from "./a46-ai-kit.js";
import {
  glossaryPrompt,
  parseGlossary,
  candidateTerms,
  type GlossaryEntry,
} from "./a46-ai-rules.js";

export async function suggestTerms(actor: K.Actor, courseId: string, max = 20) {
  await K.mustGenerate(actor, courseId);
  const g = await K.courseSources(actor, courseId, { max: 12 });
  return {
    terms: candidateTerms(g.plain, K.bounded(max, 20, 3, 50)),
    basedOn: g.refs.map((r) => r.title),
  };
}
export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { terms?: string[]; lessonIds?: string[] },
  ask?: K.Ask,
) {
  let terms = (i.terms ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 40);
  if (!terms.length) terms = (await suggestTerms(actor, courseId, 15)).terms;
  if (!terms.length) return K.fail(422, "No terms were found; give a list of terms.");
  return K.runGenerator<GlossaryEntry[]>({
    actor,
    code: "AI011",
    courseId,
    kind: "plan",
    contentType: "glossary",
    title: `Glossary (${terms.length} terms)`,
    lessonIds: i.lessonIds,
    topic: terms.join(" "),
    ask,
    build: (g) => glossaryPrompt(terms, g.sources),
    parse: (t) => parseGlossary(t, terms),
    draftOf: (entries) => ({ entries, count: entries.length }),
  });
}
export async function lookup(actor: K.Actor, courseId: string, term?: string) {
  await K.mustOpenCourse(actor, courseId);
  const rows = await K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "glossary", status: "published" },
    take: 20,
  });
  const all = rows.flatMap((r) => (r.payload as { entries?: GlossaryEntry[] }).entries ?? []);
  const q = term?.toLowerCase().trim();
  return q
    ? all.filter((e) => e.term.toLowerCase().includes(q))
    : all.sort((a, b) => a.term.localeCompare(b.term));
}
