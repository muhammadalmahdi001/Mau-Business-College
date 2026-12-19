// A43 CNT044 — source attribution: record where borrowed content came from and build the exact credit line the licence requires, shown under the lesson.
import { LICENCES, attributionLine } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  fail,
  lessonCtx,
  type Actor,
} from "./a43-kit.js";
export async function set(
  actor: Actor,
  lessonId: string,
  input: { author?: string; sourceUrl?: string | null; changed?: boolean; text?: string },
) {
  const l = await mustTeachLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  if (input.sourceUrl && !/^https?:\/\//.test(input.sourceUrl))
    fail(400, "The source link must start with http or https.");
  const lic = s?.licence ? LICENCES[s.licence] : undefined;
  if (lic?.attribution && !input.author && !input.text)
    fail(400, `${lic.name} requires you to credit the author.`);
  const text =
    input.text?.trim() ||
    attributionLine({
      title: l.title,
      author: input.author,
      sourceUrl: input.sourceUrl,
      licence: s?.licence,
      licenceUrl: s?.licenceUrl,
      changed: input.changed,
    });
  await upsertSetting(lessonId, actor.id, {
    attributionText: text.slice(0, 800),
    sourceUrl: input.sourceUrl ?? null,
  });
  return { lessonId, attribution: text };
}
export async function show(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  return { lessonId, attribution: s?.attributionText ?? null, sourceUrl: s?.sourceUrl ?? null };
}
export async function missing(actor: Actor, lessonId: string) {
  const l = await lessonCtx(lessonId);
  await mustTeachLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const lic = s?.licence ? LICENCES[s.licence] : undefined;
  return {
    lessonId,
    title: l.title,
    needsAttribution: !!lic?.attribution,
    hasAttribution: !!s?.attributionText,
    ok: !lic?.attribution || !!s?.attributionText,
  };
}
