// A6 (CNT005/006/007/036) — one place that decides how a lesson's published state and its scheduled release interact.
//
// The bug this fixes: a trainer schedules a lesson for Monday, publishes it by hand on Friday, then unpublishes it on
// Saturday. `publishAt` was never cleared, so on Monday the sweeper (lesson-publisher.ts) silently made it live again.
// Any explicit publish or unpublish now ends the schedule; only the schedule endpoint can set one.

export type PublicationState = { isPublished: boolean; publishAt: Date | null };

export type PublicationPatch = { isPublished?: boolean; publishAt?: null };

/** What to write when a trainer saves a lesson with an explicit `isPublished` value (undefined = not part of this save). */
export function publicationPatch(
  existing: PublicationState,
  requested: boolean | undefined,
): PublicationPatch {
  if (requested === undefined) return {};
  // The builder sends the current value with every save, so an unchanged value must leave a schedule alone.
  if (requested === existing.isPublished) return {};
  // Publishing now makes a schedule meaningless; unpublishing is an explicit "not yet", so a stale time must not revive it.
  return existing.publishAt !== null
    ? { isPublished: requested, publishAt: null }
    : { isPublished: requested };
}

/** Message when a requested release time can't be scheduled, otherwise null. */
export function scheduleProblem(
  publishAt: Date | null,
  state: { isPublished: boolean },
  now = new Date(),
): string | null {
  if (publishAt === null) return null; // cancelling is always allowed
  if (state.isPublished) return "This lesson is already published.";
  if (publishAt.getTime() <= now.getTime())
    return "Pick a time in the future (or just publish the lesson now).";
  if (publishAt.getTime() - now.getTime() > 366 * 86_400_000)
    return "Pick a release date within the next year.";
  return null;
}
