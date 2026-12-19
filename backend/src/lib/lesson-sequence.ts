// A6b (CNT026, CNT027) — lesson order, previous/next navigation and optional enforced sequencing.
//
// Gaps these close:
//  * the learner's course page had no next/previous navigation and no "continue where you left off";
//  * the order of lessons could be edited but never mattered: any lesson could be opened or marked complete in any order,
//    even where the trainer meant the course to be taken step by step;
//  * a trainer could not require order, and the offline bundle would have handed out every lesson regardless.
// Pure functions, no database imports.

export type SeqModule = { id: string; order: number; lessons: { id: string; order: number }[] };

/** Every lesson id in course order: module order, then lesson order inside the module. */
export function orderedLessonIds(modules: SeqModule[]): string[] {
  return [...modules]
    .sort((a, b) => a.order - b.order)
    .flatMap((m) => [...m.lessons].sort((a, b) => a.order - b.order).map((l) => l.id));
}

export type SequenceState = {
  /** Lessons the learner cannot open yet. Always empty when the course is not sequential. */
  locked: Set<string>;
  /** First lesson not yet completed (where "Continue" goes); null when everything is done or there are no lessons. */
  nextId: string | null;
};

/** With sequencing on, lessons up to and including the first incomplete one are open; everything after it is locked. */
export function sequenceState(
  flat: string[],
  completed: ReadonlySet<string>,
  sequential: boolean,
): SequenceState {
  const firstIncomplete = flat.findIndex((id) => !completed.has(id));
  const nextId = firstIncomplete === -1 ? null : flat[firstIncomplete];
  const locked = new Set<string>();
  if (sequential && firstIncomplete !== -1)
    for (const id of flat.slice(firstIncomplete + 1)) locked.add(id);
  return { locked, nextId };
}

export function neighbours(
  flat: string[],
  lessonId: string,
): { prevId: string | null; nextId: string | null } {
  const i = flat.indexOf(lessonId);
  if (i === -1) return { prevId: null, nextId: null };
  return { prevId: i > 0 ? flat[i - 1] : null, nextId: i < flat.length - 1 ? flat[i + 1] : null };
}

export const LOCKED_MESSAGE = "This course is taken in order. Finish the earlier lessons first.";

/** True when the learner may not open or complete this lesson yet. A lesson outside the course's visible order is not "locked" (it is simply not found). */
export function isLocked(
  flat: string[],
  completed: ReadonlySet<string>,
  sequential: boolean,
  lessonId: string,
): boolean {
  return sequenceState(flat, completed, sequential).locked.has(lessonId);
}

const CONTENT_FIELDS = [
  "contentBody",
  "contentUrl",
  "blocks",
  "mediaAssetId",
  "media",
  "mediaMap",
  "attachments",
] as const;

/** A locked lesson as the learner receives it: title and position only, no content, media or links. */
export function lockedStub<T extends Record<string, unknown>>(lesson: T): T & { locked: true } {
  const out: Record<string, unknown> = { ...lesson, locked: true };
  for (const f of CONTENT_FIELDS) if (f in out) out[f] = f === "mediaMap" ? {} : null;
  return out as T & { locked: true };
}

/**
 * A9 (STU007): lessons whose completion must also be cleared when the learner un-completes `lessonId`.
 * In an in-order course the lessons after it would otherwise stay "completed" while being locked again, inflating progress.
 */
export function completionsToClear(
  flat: string[],
  lessonId: string,
  sequential: boolean,
): string[] {
  const i = flat.indexOf(lessonId);
  if (i === -1) return [lessonId];
  return sequential ? flat.slice(i) : [lessonId];
}
