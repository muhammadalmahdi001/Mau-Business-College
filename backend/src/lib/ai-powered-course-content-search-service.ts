// A46 AI002 — AI-powered course-content search: ranked search over a course's published lessons and approved knowledge entries (BM25, title-weighted, typo-tolerant), limited to what the person's role may give to AI; optionally an AI answer written only from the top results with [n] citations that are checked against the results. Every search is logged; staff can see searches that found nothing.
import * as K from "./a46-ai-kit.js";
import * as consent from "./student-ai-consent-settings-service.js";
import { bm25Search, type Doc } from "./a46-ai-rules.js";
import { citationMarkers, stripInvalidMarkers } from "./a45-aitrust-rules.js";

async function corpus(courseId: string): Promise<Doc[]> {
  const unitId = await K.kb(courseId);
  const [lessons, entries] = await Promise.all([
    K.prisma.lesson.findMany({
      where: { module: { courseId }, isPublished: true, approvalStatus: "approved" },
      select: { id: true, title: true, contentBody: true },
      take: 500,
    }),
    K.prisma.knowledgeBaseEntry.findMany({
      where: { unitId, isApproved: true },
      select: { id: true, title: true, summary: true },
      take: 500,
    }),
  ]);
  return [
    ...lessons.map((l) => ({
      id: l.id,
      type: "lesson",
      title: l.title,
      text: l.contentBody ?? "",
    })),
    ...entries.map((e) => ({ id: e.id, type: "knowledge", title: e.title, text: e.summary })),
  ];
}
export async function search(
  actor: K.Actor,
  courseId: string,
  query: string,
  opts: { answer?: boolean; limit?: number } = {},
  ask?: K.Ask,
) {
  const q = query.trim();
  if (q.length < 2) return K.fail(400, "Type at least two characters.");
  if (q.length > 300) return K.fail(400, "Keep the search under 300 characters.");
  await K.mustOpenCourse(actor, courseId);
  const ok = await (
    await import("./ai-authorized-resources-service.js")
  ).decide(actor.role, "course_content");
  if (!ok.allowed) return K.fail(403, "Course search is not open to your role.");
  const hits = bm25Search(await corpus(courseId), q, {
    fuzzy: true,
    limit: K.bounded(opts.limit, 8, 1, 20),
  });
  const log = await K.prisma.a46SearchLog.create({
    data: { userId: actor.id, courseId, query: q.slice(0, 300), resultCount: hits.length },
  });
  let answer: {
    text: string;
    citations: number[];
    removed: number[];
    disclosure: string | null;
  } | null = null;
  let answerNote: string | null = null;
  if (opts.answer && hits.length) {
    const c = await consent.decide(actor.id, "search_answers");
    if (!c.allowed) answerNote = c.message ?? "Search answers need your consent first.";
    else {
      try {
        const src = hits
          .slice(0, 4)
          .map((h, i) => `[${i + 1}] ${h.title}: ${h.snippet}`)
          .join("\n");
        const out = await K.callModel({
          actor,
          code: "AI002",
          feature: "practice-generator",
          courseId,
          system:
            "Answer the student's question in under 120 words using only the numbered extracts. Cite with [n]. If they do not answer it, say so.",
          prompt: `Question: ${q}\n\nExtracts:\n${src}`,
          maxTokens: 500,
          contentType: "search_answer",
          ask,
          cacheSafe: true,
          screenInput: q,
        });
        const fixed = stripInvalidMarkers(out.text, Math.min(4, hits.length));
        answer = {
          text: fixed.text,
          citations: citationMarkers(fixed.text),
          removed: fixed.removed,
          disclosure: out.disclosure,
        };
      } catch (e) {
        answerNote = `The AI answer is not available (${(e as Error).message}). The matching lessons are listed below.`;
      }
    }
  }
  return { searchId: log.id, query: q, results: hits, answer, answerNote };
}
/** Records which result was opened, so the ranking can be judged. */
export async function opened(actor: K.Actor, searchId: string, type: string, ref: string) {
  const r = await K.prisma.a46SearchLog.findUnique({ where: { id: searchId } });
  if (!r || r.userId !== actor.id) return K.fail(404, "Search not found.");
  return K.prisma.a46SearchLog.update({
    where: { id: searchId },
    data: { openedType: type.slice(0, 20), openedRef: ref.slice(0, 60) },
  });
}
/** For trainers: what learners searched for and did not find. */
export async function gaps(actor: K.Actor, courseId: string, days = 30) {
  await K.mustTeachCourse(actor, courseId);
  const since = new Date(Date.now() - K.bounded(days, 30, 1, 365) * 86_400_000);
  const rows = await K.prisma.a46SearchLog.findMany({
    where: { courseId, createdAt: { gte: since } },
    select: { query: true, resultCount: true, openedRef: true },
    take: 5000,
  });
  const m = new Map<string, { n: number; empty: number; opened: number }>();
  for (const r of rows) {
    const k = r.query.toLowerCase().trim();
    const x = m.get(k) ?? { n: 0, empty: 0, opened: 0 };
    x.n++;
    if (!r.resultCount) x.empty++;
    if (r.openedRef) x.opened++;
    m.set(k, x);
  }
  const all = [...m.entries()].map(([query, v]) => ({
    query,
    searches: v.n,
    noResults: v.empty,
    opened: v.opened,
  }));
  return {
    total: rows.length,
    noResults: all
      .filter((x) => x.noResults)
      .sort((a, b) => b.searches - a.searches)
      .slice(0, 25),
    popular: all.sort((a, b) => b.searches - a.searches).slice(0, 25),
  };
}
