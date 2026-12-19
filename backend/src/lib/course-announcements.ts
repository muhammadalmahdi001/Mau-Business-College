// A6b (CRS031) — rules for course announcements: ordering, pinning and posting limits.
//
// Gaps these close:
//  * pinnedUntil was stored but never used, so a pinned notice sat in date order with everything else;
//  * pinnedUntil could be in the past, and could not be changed or cleared after posting;
//  * announcements could be posted to an archived course;
//  * the routes answered { error } while the app only reads { message }, so trainers saw "Request failed (403)".
// Pure functions, no database imports.

export const IMPORTANCE = ["low", "normal", "high", "urgent"] as const;
export type Importance = (typeof IMPORTANCE)[number];
const WEIGHT: Record<string, number> = { urgent: 3, high: 2, normal: 1, low: 0 };

export type AnnouncementLike = {
  importance: string;
  pinnedUntil?: Date | string | null;
  createdAt: Date | string;
};

const ms = (d: Date | string) => new Date(d).getTime();

export function isPinned(a: Pick<AnnouncementLike, "pinnedUntil">, now: Date): boolean {
  return !!a.pinnedUntil && ms(a.pinnedUntil) > now.getTime();
}

/** Pinned notices first (most urgent, then newest), then everything else newest first. Does not mutate its input. */
export function sortAnnouncements<T extends AnnouncementLike>(list: T[], now: Date): T[] {
  return [...list].sort((a, b) => {
    const pa = isPinned(a, now),
      pb = isPinned(b, now);
    if (pa !== pb) return pa ? -1 : 1;
    if (pa && pb && WEIGHT[a.importance] !== WEIGHT[b.importance])
      return (WEIGHT[b.importance] ?? 1) - (WEIGHT[a.importance] ?? 1);
    return ms(b.createdAt) - ms(a.createdAt);
  });
}

/** A pin must end in the future and within a year. Null clears a pin. */
export function pinProblem(pinnedUntil: Date | null | undefined, now: Date): string | null {
  if (!pinnedUntil) return null;
  if (pinnedUntil <= now) return "Choose a pin end date in the future.";
  if (pinnedUntil.getTime() > now.getTime() + 365 * 86_400_000)
    return "A notice can be pinned for at most a year.";
  return null;
}

export function postingProblem(
  course: { archivedAt?: Date | null } | null,
): { status: number; message: string } | null {
  if (!course) return { status: 404, message: "Course not found." };
  if (course.archivedAt)
    return {
      status: 409,
      message: "This course is archived, so it can no longer receive announcements.",
    };
  return null;
}
