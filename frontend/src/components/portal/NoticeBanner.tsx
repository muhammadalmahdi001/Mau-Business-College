// Batch 71 — KOBS-018: shows active incidents and upcoming/ongoing maintenance at the top of every portal page.
import { useEffect, useState } from "react";
import { dataSaverOn, pollEvery } from "../../lib/lowBandwidth"; // A30 MOB020

type Notice = {
  id: string;
  kind: "incident" | "maintenance";
  severity: string;
  title: string;
  message: string;
  startsAt: string;
  endsAt: string | null;
  updates?: { at: string; text: string }[];
};

export default function NoticeBanner() {
  const [notices, setNotices] = useState<Notice[]>([]);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/notices/active")
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => live && Array.isArray(d) && setNotices(d))
        .catch(() => undefined);
    load();
    const t = setInterval(
      () => {
        if (!document.hidden) load();
      },
      pollEvery(120_000, dataSaverOn()),
    );
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  if (!notices.length) return null;
  return (
    <div role="region" aria-label="Service notices">
      {notices.map((n) => (
        <p
          key={n.id}
          role={n.kind === "incident" ? "alert" : "status"}
          className={`border-b px-6 py-2 text-sm ${n.kind === "incident" ? "border-red-200 bg-red-50 text-red-700" : "border-gold/40 bg-gold/15 text-ink"}`}
        >
          <strong>
            {n.kind === "incident" ? "Service issue: " : "Planned maintenance: "}
            {n.title}.
          </strong>{" "}
          {n.message}
          {n.kind === "incident" && n.updates && n.updates.length > 0 && (
            <>
              {" "}
              <span className="opacity-80">
                Latest update (
                {new Date(n.updates[n.updates.length - 1].at).toLocaleTimeString("en-KE", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                ): {n.updates[n.updates.length - 1].text}
              </span>
            </>
          )}
          {n.kind === "maintenance" && n.endsAt && (
            <>
              {" "}
              ({new Date(n.startsAt).toLocaleString("en-KE")} –{" "}
              {new Date(n.endsAt).toLocaleString("en-KE")})
            </>
          )}
        </p>
      ))}
    </div>
  );
}
