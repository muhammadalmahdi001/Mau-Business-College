// A55 — the trainer's in-class toolkit: pick one of your live classes, then run polls and quizzes, breakout rooms, shared files, see class feedback and handle problem reports.
// Real routes: GET /live-classes/mine, then everything in components/portal/LiveClassRoom.tsx (/registry-live43).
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
import { trainerLinks as links } from "./trainerLinks";

type Session = {
  id: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  course: { title: string };
};
const RANK: Record<string, number> = { LIVE: 0, SCHEDULED: 1, ENDED: 2, CANCELLED: 3 };
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function TrainerLiveRoom() {
  const userName = useCurrentUserName();
  const [sp, setSp] = useSearchParams();
  const q = useGet<Session[]>("/live-classes/mine");
  const sorted = useMemo(
    () =>
      [...(q.data ?? [])].sort(
        (a, b) =>
          (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) ||
          (a.status === "ENDED"
            ? +new Date(b.scheduledAt) - +new Date(a.scheduledAt)
            : +new Date(a.scheduledAt) - +new Date(b.scheduledAt)),
      ),
    [q.data],
  );
  const chosen =
    sorted.find((s) => s.id === sp.get("session")) ??
    sorted.find((s) => s.status !== "CANCELLED" && s.status !== "ENDED") ??
    sorted[0];
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Live class room</h1>
      <div className="mt-4">
        <LiveClassPortalIntegration />
      </div>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        The tools you use while a class runs — and after it. To schedule a class or open the
        meeting, use Live Teaching.
      </p>
      <div className="mt-4">
        <Loaded
          q={q}
          empty={
            <EmptyState title="No live classes yet" hint="Schedule one in Live Teaching first." />
          }
        >
          {() =>
            !sorted.length ? (
              <EmptyState title="No live classes yet" hint="Schedule one in Live Teaching first." />
            ) : (
              <PortalSection title="Choose a class">
                <div className="max-w-xl">
                  <Pick
                    label="Class"
                    value={chosen?.id ?? ""}
                    onChange={(v) => setSp({ session: v })}
                    options={sorted.map((s) => ({
                      id: s.id,
                      label: `${s.title} — ${s.course.title} (${when(s.scheduledAt)})`,
                    }))}
                    none="Choose…"
                  />
                </div>
                {chosen && (
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink/70">
                    <Badge
                      tone={
                        chosen.status === "LIVE"
                          ? "ok"
                          : chosen.status === "CANCELLED"
                            ? "danger"
                            : "neutral"
                      }
                    >
                      {chosen.status.toLowerCase()}
                    </Badge>
                    {when(chosen.scheduledAt)} · {chosen.durationMinutes} min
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
            <LiveClassRoom key={chosen.id} sessionId={chosen.id} host />
          </PortalSection>
        </div>
      )}
      <RelatedTools area="trainerLiveRoom" />
    </PortalShell>
  );
}
