// A42 ACC008 — captions for lesson video. Trainers paste WebVTT or SRT; the timing is checked (no overlaps, cues end after they start, lines short enough, share of the lesson covered) before a caption can be published. Learners' players pick the published track for their language.
import { saveAlternative, listFor } from "./a42-acc-core.js";
import { captionQuality } from "./a42-acc-rules.js";
import type { Actor } from "./a42-kit.js";
import { lessonOf } from "./a42-acc-core.js";
export const save = (
  actor: Actor,
  lessonId: string,
  i: { language?: string; body: string; publish?: boolean },
) => saveAlternative(actor, lessonId, "caption", i);
export const list = (lessonId: string) => listFor(lessonId, ["caption"]);
export async function check(lessonId: string, body: string) {
  const l = await lessonOf(lessonId);
  return captionQuality(body, l.durationMins);
}
