// A31 LIVE004/011/012/018/019/025/039 — co-hosts, hand-raising, removing participants, recording access, rescheduling, lesson links. Pure rules.
export const MAX_COHOSTS = 3;
export function cohostProblem(
  hostUserId: string,
  candidateUserId: string,
  candidateRole: string | null,
  existing: string[],
): string | null {
  if (candidateUserId === hostUserId) return "The host is already in charge of the session.";
  if (
    !candidateRole ||
    !["TRAINER", "SUPER_ADMIN", "PROGRAMME_COORDINATOR"].includes(candidateRole)
  )
    return "Only a trainer or coordinator can be a co-host.";
  if (existing.includes(candidateUserId)) return "That person is already a co-host.";
  if (existing.length >= MAX_COHOSTS) return `A session can have at most ${MAX_COHOSTS} co-hosts.`;
  return null;
}
export const sessionRole = (
  userId: string,
  hostUserId: string,
  isSuperAdmin: boolean,
  cohosts: string[],
): "host" | "cohost" | "attendee" =>
  userId === hostUserId || isSuperAdmin ? "host" : cohosts.includes(userId) ? "cohost" : "attendee";

export function handProblem(
  status: string,
  alreadyRaised: boolean,
  raising: boolean,
  joined: boolean,
): string | null {
  if (status !== "LIVE") return "Hands can only be raised while the class is live.";
  if (!joined) return "Join the class before raising your hand.";
  if (raising && alreadyRaised) return "Your hand is already up.";
  if (!raising && !alreadyRaised) return "Your hand is not up.";
  return null;
}
export type Hand = { userId: string; raisedAt: Date; loweredAt: Date | null };
/** The queue in the order hands went up; a person appears once. */
export function handQueue(rows: Hand[]) {
  const seen = new Set<string>();
  return rows
    .filter((r) => !r.loweredAt)
    .sort((a, b) => a.raisedAt.getTime() - b.raisedAt.getTime())
    .filter((r) => (seen.has(r.userId) ? false : (seen.add(r.userId), true)))
    .map((r, i) => ({ userId: r.userId, raisedAt: r.raisedAt, position: i + 1 }));
}

export function removeProblem(
  target: { userId: string; role: string },
  actorUserId: string,
  hostUserId: string,
  reason: string | null | undefined,
  alreadyBarred: boolean,
): string | null {
  if (target.userId === actorUserId) return "You cannot remove yourself.";
  if (target.userId === hostUserId || target.role === "host" || target.role === "cohost")
    return "The host and co-hosts cannot be removed.";
  if ((reason ?? "").trim().length < 5) return "Give a short reason (at least 5 characters).";
  if (alreadyBarred) return "That person is already removed from this session.";
  return null;
}

export const RECORDING_ACCESS = ["course", "staff_only"] as const;
export type RecordingAccess = (typeof RECORDING_ACCESS)[number];
export function recordingPolicyProblem(
  p: { access: string; expiresAt?: Date | null },
  sessionStatus: string,
  hasRecording: boolean,
  now: Date,
): string | null {
  if (!(RECORDING_ACCESS as readonly string[]).includes(p.access))
    return "Access must be course or staff_only.";
  if (sessionStatus !== "ENDED")
    return "A recording can only be published after the class has ended.";
  if (!hasRecording) return "Attach the recording first.";
  if (p.expiresAt && p.expiresAt.getTime() <= now.getTime())
    return "The expiry date must be in the future.";
  return null;
}
/** What a person may see of a recording. Published + course access + not expired → enrolled students; staff always. */
export function recordingVisible(
  policy: {
    access: string;
    publishedAt: Date | null;
    expiresAt: Date | null;
    unpublishedAt: Date | null;
  } | null,
  isStaff: boolean,
  now: Date,
): boolean {
  if (isStaff) return true;
  if (!policy || !policy.publishedAt || policy.unpublishedAt) return false;
  if (policy.access !== "course") return false;
  return !policy.expiresAt || policy.expiresAt.getTime() > now.getTime();
}

export type Slot = {
  id: string;
  scheduledAt: Date;
  durationMinutes: number;
  status: string;
  title: string;
};
/** Another live session by the same host that overlaps the proposed time. */
export function clashingSession(
  hostSessions: Slot[],
  proposed: { id?: string; scheduledAt: Date; durationMinutes: number },
): Slot | null {
  const start = proposed.scheduledAt.getTime(),
    end = start + proposed.durationMinutes * 60_000;
  return (
    hostSessions.find(
      (s) =>
        s.id !== proposed.id &&
        (s.status === "SCHEDULED" || s.status === "LIVE") &&
        s.scheduledAt.getTime() < end &&
        s.scheduledAt.getTime() + s.durationMinutes * 60_000 > start,
    ) ?? null
  );
}
export function changeEntry(
  before: { scheduledAt: Date; durationMinutes: number },
  after: { scheduledAt: Date; durationMinutes: number },
  reason: string | null | undefined,
) {
  if (
    before.scheduledAt.getTime() === after.scheduledAt.getTime() &&
    before.durationMinutes === after.durationMinutes
  )
    return null;
  return {
    fromAt: before.scheduledAt,
    toAt: after.scheduledAt,
    fromMinutes: before.durationMinutes,
    toMinutes: after.durationMinutes,
    reason: (reason ?? "").trim().slice(0, 200) || null,
  };
}

export function lessonLinkProblem(
  sessionCourseId: string,
  lessonCourseId: string | null,
  alreadyLinked: boolean,
): string | null {
  if (!lessonCourseId) return "Lesson not found.";
  if (lessonCourseId !== sessionCourseId) return "That lesson belongs to a different course.";
  if (alreadyLinked) return "That lesson is already linked.";
  return null;
}
