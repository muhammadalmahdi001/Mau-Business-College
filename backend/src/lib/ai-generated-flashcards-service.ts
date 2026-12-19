// A46 AI008 — AI-generated flashcards: cards are written from the course's own published lessons, checked (no empty or duplicate cards, answers supported by the sources), queued for a trainer to approve, and only then shown to learners, who can study them in a shuffled deck.
import * as K from "./a46-ai-kit.js";
import { flashcardPrompt, parseFlashcards, type Flashcard } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { count?: number; topic?: string; lessonIds?: string[] },
  ask?: K.Ask,
) {
  const count = K.bounded(i.count, 12, 3, 30);
  return K.runGenerator<Flashcard[]>({
    actor,
    code: "AI008",
    courseId,
    kind: "plan",
    contentType: "flashcards",
    title: `Flashcards${i.topic ? `: ${i.topic}` : ""}`,
    topic: i.topic,
    lessonIds: i.lessonIds,
    ask,
    feature: "trainer-assist",
    build: (g) => flashcardPrompt(g.sources, count, i.topic),
    parse: (t, src) => parseFlashcards(t, 30, src),
    draftOf: (cards) => ({ cards, count: cards.length }),
  });
}
/** Approved decks for a course, learner-facing. Cards come back shuffled when `shuffle` is set (seeded so a page reload keeps the order). */
export async function deck(
  actor: K.Actor,
  courseId: string,
  opts: { shuffle?: boolean; seed?: number; topic?: string } = {},
) {
  await K.mustOpenCourse(actor, courseId);
  const sets = await K.prisma.a46AiContent.findMany({
    where: { courseId, kind: "flashcards", status: "published" },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  let cards = sets.flatMap((s) =>
    ((s.payload as { cards?: Flashcard[] }).cards ?? []).map((c) => ({ ...c, setId: s.id })),
  );
  if (opts.topic)
    cards = cards.filter((c) => (c.topic ?? "").toLowerCase().includes(opts.topic!.toLowerCase()));
  if (opts.shuffle) {
    let s = (opts.seed ?? 1) >>> 0 || 1;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let n = cards.length - 1; n > 0; n--) {
      const k = Math.floor(rnd() * (n + 1));
      [cards[n], cards[k]] = [cards[k], cards[n]];
    }
  }
  return {
    courseId,
    sets: sets.length,
    cards,
    notice: "Study cards written with AI and checked by your trainer.",
  };
}
export const runs = (actor: K.Actor) => K.recentRuns(actor, "AI008");
