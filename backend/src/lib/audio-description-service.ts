// A42 ACC010 — audio description for video where the pictures carry meaning: either a described version (link or uploaded file) or a text description of the visuals.
import { saveAlternative, listFor } from "./a42-acc-core.js";
import type { Actor } from "./a42-kit.js";
export const save = (
  actor: Actor,
  lessonId: string,
  i: { language?: string; body?: string; url?: string; mediaAssetId?: string; publish?: boolean },
) => saveAlternative(actor, lessonId, "audio_description", i);
export const list = (lessonId: string) => listFor(lessonId, ["audio_description"]);
