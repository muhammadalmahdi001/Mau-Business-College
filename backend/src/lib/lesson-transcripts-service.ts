// A42 ACC009 — transcripts for lesson audio and video: full text that can be read, searched, resized and read aloud. Shown in a collapsible panel beneath the player.
import { saveAlternative, listFor } from "./a42-acc-core.js";
import type { Actor } from "./a42-kit.js";
export const save = (
  actor: Actor,
  lessonId: string,
  i: { language?: string; body: string; publish?: boolean },
) => saveAlternative(actor, lessonId, "transcript", i);
export const list = (lessonId: string) => listFor(lessonId, ["transcript"]);
