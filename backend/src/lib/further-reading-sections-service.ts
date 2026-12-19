// A43 CNT058 — further-reading sections: a validated list of books, articles, videos and standards per lesson, with an optional link check run by the trainer.
import { readingItemProblems } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  parseJsonArray,
  fail,
  type Actor,
} from "./a43-kit.js";
type Item = { title: string; url?: string | null; kind?: string; note?: string };
export async function set(actor: Actor, lessonId: string, items: Item[]) {
  await mustTeachLesson(actor, lessonId);
  if (items.length > 30) fail(400, "At most 30 items.");
  const bad = items.flatMap((i, n) => readingItemProblems(i).map((p) => `Item ${n + 1}: ${p}`));
  if (bad.length) fail(400, bad.join(" "));
  const seen = new Set<string>();
  for (const i of items) {
    const k = (i.url ?? i.title).toLowerCase();
    if (seen.has(k)) fail(400, `"${i.title}" is listed twice.`);
    seen.add(k);
  }
  await upsertSetting(lessonId, actor.id, { furtherReading: items });
  return { lessonId, count: items.length };
}
export async function show(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const items = parseJsonArray<Item>(s?.furtherReading);
  const groups: Record<string, Item[]> = {};
  for (const i of items) (groups[i.kind ?? "article"] ??= []).push(i);
  return { lessonId, items, groups };
}
export async function checkLinks(actor: Actor, lessonId: string, fetchImpl: typeof fetch = fetch) {
  await mustTeachLesson(actor, lessonId);
  const items = parseJsonArray<Item>((await settingOf(lessonId))?.furtherReading).filter(
    (i) => i.url,
  );
  const out = [];
  for (const i of items.slice(0, 15)) {
    try {
      const r = await fetchImpl(i.url!, {
        method: "HEAD",
        signal: AbortSignal.timeout(6000),
        redirect: "follow",
      });
      out.push({ title: i.title, url: i.url, ok: r.ok, status: r.status });
    } catch (e) {
      out.push({ title: i.title, url: i.url, ok: false, status: 0, error: (e as Error).message });
    }
  }
  return out;
}
