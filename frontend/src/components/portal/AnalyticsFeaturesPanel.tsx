// A41 ANA009/011/028 — course analytics for trainers: who takes part in discussions, which lessons lose learners, how support interventions ended. Each section can be downloaded (csv, xlsx, pdf).
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
type Part = {
  participationRate: number;
  averagePostsPerStudent: number;
  replyShare: number;
  topTenPercentShare: number;
  bands: Record<string, number>;
  rows: { userId: string; student: string; posts: number; replies: number; band: string }[];
};
type Eng = {
  averageViewRate: number;
  averageFinishRate: number;
  biggestDropAt: { lesson: string; drop: number } | null;
  limitation: string;
  rows: {
    lessonId: string;
    module: string;
    lesson: string;
    viewRate: number;
    finishRate: number;
    dropFromPrevious: number;
    band: string;
  }[];
};
type Intv = {
  total: number;
  open: number;
  closed: number;
  improvementRate: number;
  medianDaysToClose: number;
  openOver14Days: number;
  byOutcome: Record<string, number>;
  note: string;
};
const dl = (path: string) => `/api${path}`;
export default function AnalyticsFeaturesPanel({ courseId }: { courseId: string }) {
  const [p, setP] = useState<Part | null>(null),
    [e, setE] = useState<Eng | null>(null),
    [i, setI] = useState<Intv | null>(null),
    [err, setErr] = useState(""),
    [days, setDays] = useState(30);
  useEffect(() => {
    setErr("");
    apiFetch<Part>(`/registry-ana41/participation/${courseId}?days=${days}`)
      .then(setP)
      .catch((x: Error) => setErr(x.message));
    apiFetch<Eng>(`/registry-ana41/engagement/${courseId}`)
      .then(setE)
      .catch(() => undefined);
    apiFetch<Intv>(`/registry-ana41/interventions?courseId=${courseId}`)
      .then(setI)
      .catch(() => undefined);
  }, [courseId, days]);
  const dlink = (path: string, label: string) => (
    <a className="underline text-sm" href={dl(path)} download>
      {label}
    </a>
  );
  return (
    <section aria-label="Course analytics" className="space-y-6">
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      {p && (
        <div>
          <div className="flex items-center gap-3">
            <h3 className="font-semibold">Discussion participation</h3>
            <label className="text-sm">
              Last{" "}
              <select
                value={days}
                onChange={(x) => setDays(Number(x.target.value))}
                className="rounded-sm border border-line"
              >
                <option value={7}>7</option>
                <option value={30}>30</option>
                <option value={90}>90</option>
              </select>{" "}
              days
            </label>
            {dlink(`/registry-ana41/participation/${courseId}?format=csv&days=${days}`, "CSV")}
          </div>
          <p className="text-sm">
            {p.participationRate}% of learners posted · {p.averagePostsPerStudent} posts each on
            average · {p.replyShare}% are replies · the top 10% wrote {p.topTenPercentShare}% of
            posts.
          </p>
          <p className="text-sm">
            Silent {p.bands.silent} · Occasional {p.bands.occasional} · Active {p.bands.active} ·
            Leading {p.bands.leading}
          </p>
          <details>
            <summary className="cursor-pointer text-sm">Learners who have not posted</summary>
            <ul className="text-sm">
              {p.rows
                .filter((r) => r.band === "silent")
                .map((r) => (
                  <li key={r.userId}>{r.student}</li>
                ))}
            </ul>
          </details>
        </div>
      )}
      {e && (
        <div>
          <div className="flex items-center gap-3">
            <h3 className="font-semibold">Lesson engagement</h3>
            {dlink(`/registry-ana41/engagement/${courseId}?format=csv`, "CSV")}
          </div>
          <p className="text-sm">
            Average opened {e.averageViewRate}% · average finished {e.averageFinishRate}%
            {e.biggestDropAt
              ? ` · biggest drop at “${e.biggestDropAt.lesson}” (−${e.biggestDropAt.drop} points)`
              : ""}
          </p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <caption className="sr-only">Engagement per lesson</caption>
              <thead>
                <tr>
                  <th className="text-left">Lesson</th>
                  <th>Opened %</th>
                  <th>Finished %</th>
                  <th>Drop</th>
                  <th>Band</th>
                </tr>
              </thead>
              <tbody>
                {e.rows.map((r) => (
                  <tr key={r.lessonId}>
                    <td>
                      {r.module} · {r.lesson}
                    </td>
                    <td className="text-center">{r.viewRate}</td>
                    <td className="text-center">{r.finishRate}</td>
                    <td className="text-center">{r.dropFromPrevious}</td>
                    <td>{r.band}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-600">{e.limitation}</p>
        </div>
      )}
      {i && (
        <div>
          <div className="flex items-center gap-3">
            <h3 className="font-semibold">Support intervention outcomes</h3>
            {dlink(`/registry-ana41/interventions?courseId=${courseId}&format=csv`, "CSV")}
          </div>
          <p className="text-sm">
            {i.total} interventions · {i.open} open ({i.openOver14Days} for over 14 days) ·{" "}
            {i.improvementRate}% of closed ones improved · median {i.medianDaysToClose} days to
            close.
          </p>
          <p className="text-xs text-slate-600">{i.note}</p>
        </div>
      )}
    </section>
  );
}
