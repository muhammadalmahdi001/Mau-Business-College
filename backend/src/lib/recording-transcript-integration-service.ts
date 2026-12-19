// A43 LIVE032 — recording transcript integration: builds a readable, speaker-labelled transcript from the stored captions (or an uploaded WebVTT), attaches it to the recording, and offers keyword search with time offsets.
import { prisma } from "./prisma.js";
import { parseVtt, transcriptText, captionProblems } from "./a43-live-rules.js";
import { mustHost, mustJoin, displayNameOf } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function importVtt(actor: Actor, sessionId: string, vtt: string) {
  await mustHost(actor, sessionId);
  const caps = parseVtt(vtt);
  if (!caps.length) fail(400, "No caption lines found in that file.");
  const pr = captionProblems(caps);
  if (pr.length > 20) fail(400, `The file has too many timing problems (${pr.length}).`);
  await prisma.a43LiveCaption.deleteMany({ where: { sessionId, source: "import" } });
  await prisma.a43LiveCaption.createMany({
    data: caps.map((c) => ({
      sessionId,
      startMs: c.startMs,
      endMs: c.endMs,
      text: c.text.slice(0, 200),
      source: "import",
    })),
  });
  return { lines: caps.length, warnings: pr.slice(0, 10) };
}
export async function get(actor: Actor, sessionId: string) {
  await mustJoin(actor, sessionId);
  const rows = await prisma.a43LiveCaption.findMany({
    where: { sessionId },
    orderBy: { startMs: "asc" },
    take: 30000,
  });
  if (!rows.length) return fail(404, "There is no transcript for this class yet.");
  const names: Record<string, string> = {};
  for (const id of new Set(rows.map((r) => r.speakerId).filter((x): x is string => !!x)))
    names[id] = await displayNameOf(id);
  const text = transcriptText(
    rows.map((r) => ({ startMs: r.startMs, endMs: r.endMs, text: r.text, speaker: r.speakerId })),
    names,
  );
  return { sessionId, words: text.split(/\s+/).length, text, lines: rows.length };
}
export async function search(actor: Actor, sessionId: string, q: string) {
  await mustJoin(actor, sessionId);
  if (q.trim().length < 2) fail(400, "Type at least 2 letters.");
  const rows = await prisma.a43LiveCaption.findMany({
    where: { sessionId, text: { contains: q.trim(), mode: "insensitive" } },
    orderBy: { startMs: "asc" },
    take: 50,
  });
  return rows.map((r) => ({
    atMs: r.startMs,
    at: `${Math.floor(r.startMs / 60000)}:${String(Math.floor((r.startMs % 60000) / 1000)).padStart(2, "0")}`,
    text: r.text,
  }));
}
export async function attachToRecording(actor: Actor, sessionId: string) {
  const s = await mustHost(actor, sessionId);
  const t = await get(actor, sessionId);
  const lessonLinks = await prisma.liveSessionLesson.findMany({
    where: { sessionId },
    select: { lessonId: true },
    take: 20,
  });
  let linked = 0;
  for (const l of lessonLinks) {
    const ex = await prisma.a11yMediaAlternative.findFirst({
      where: { lessonId: l.lessonId, kind: "transcript", language: "en" },
    });
    if (ex)
      await prisma.a11yMediaAlternative.update({
        where: { id: ex.id },
        data: { body: t.text, status: "draft", updatedAt: new Date() },
      });
    else
      await prisma.a11yMediaAlternative.create({
        data: {
          lessonId: l.lessonId,
          kind: "transcript",
          language: "en",
          body: t.text,
          status: "draft",
          createdById: actor.id,
        },
      });
    linked++;
  }
  return { sessionId: s.id, words: t.words, lessonsUpdated: linked };
}
