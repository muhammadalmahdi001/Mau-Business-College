// A55 — the learner's side of a live class: answer polls and quizzes, find your breakout room, open files the trainer shared, rate the class and report a problem.
// Real routes: GET /me/courses, GET /live-classes/course/:id, then everything in components/portal/LiveClassRoom.tsx (/registry-live43).
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import LiveClassPortalIntegration from "../../components/portal/LiveClassPortalIntegration";
import LiveClassRoom from "../../components/portal/LiveClassRoom";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, useGet } from "../../components/portal/ui51";
import { Pick } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

type Course = { courseId: string; title: string };
type Session = {
  id: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
};
const RANK: Record<string, number> = { LIVE: 0, SCHEDULED: 1, ENDED: 2, CANCELLED: 3 };
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function StudentLiveRoom() {
  const userName = useCurrentUserName();
  const [sp, setSp] = useSearchParams();
  const courses = useGet<Course[]>("/me/courses");
  const courseId = sp.get("course") ?? courses.data?.[0]?.courseId ?? "";
  const sessions = useGet<Session[]>(courseId ? `/live-classes/course/${courseId}` : null, [
    courseId,
  ]);
  const sorted = useMemo(
    () =>
      [...(sessions.data ?? [])]
        .filter((s) => s.status !== "CANCELLED")
        .sort(
          (a, b) =>
            (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) ||
            (a.status === "ENDED"
              ? +new Date(b.scheduledAt) - +new Date(a.scheduledAt)
              : +new Date(a.scheduledAt) - +new Date(b.scheduledAt)),
        ),
    [sessions.data],
  );
  const chosen = sorted.find((s) => s.id === sp.get("session")) ?? sorted[0];
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Live class room</h1>
      <div className="mt-4">
        <LiveClassPortalIntegration />
      </div>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Take part in a class: answer polls, join your breakout room, open shared files, and tell
        your trainer how it went. To join the meeting itself, use the Join button on your course
        page.
      </p>
      <div className="mt-4">
        <Loaded q={courses}>
          {(cs) =>
            !cs.length ? (
              <EmptyState
                title="No courses yet"
                hint="Once you are on a class list, its live classes appear here."
              />
            ) : (
              <PortalSection title="Choose a class">
                <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
                  <Pick
                    label="Course"
                    value={courseId}
                    onChange={(v) => setSp({ course: v })}
                    options={cs.map((c) => ({ id: c.courseId, label: c.title }))}
                    none="Choose…"
                  />
                  <Pick
                    label="Class"
                    value={chosen?.id ?? ""}
                    onChange={(v) => setSp({ course: courseId, session: v })}
                    options={sorted.map((s) => ({
                      id: s.id,
                      label: `${s.title} (${when(s.scheduledAt)})`,
                    }))}
                    none={sessions.busy ? "Loading…" : "No live classes"}
                  />
                </div>
                {chosen && (
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink/70">
                    <Badge tone={chosen.status === "LIVE" ? "ok" : "neutral"}>
                      {chosen.status.toLowerCase()}
                    </Badge>
                    {when(chosen.scheduledAt)} · {chosen.durationMinutes} min
                  </p>
                )}
                {sessions.err && (
                  <p role="alert" className="mt-2 text-sm text-red-700">
                    {sessions.err}
                  </p>
                )}
              </PortalSection>
            )
          }
        </Loaded>
      </div>
      {chosen && (
        <div className="mt-4">
          <PortalSection title={chosen.title}>
            <LiveClassRoom key={chosen.id} sessionId={chosen.id} host={false} />
          </PortalSection>
        </div>
      )}
      <RelatedTools area="studentLiveRoom" />
    </PortalShell>
  );
}
