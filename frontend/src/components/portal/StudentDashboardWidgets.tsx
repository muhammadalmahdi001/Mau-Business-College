// A31 DASH015-021/023-026/029 — widget grid for the student dashboard, with display settings.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../lib/api";

type W = {
  prefs: {
    hidden: string[];
    density: "comfortable" | "compact";
    textScale: "normal" | "large" | "xlarge";
  };
  live:
    | {
        id: string;
        title: string;
        courseTitle: string;
        scheduledAt: string;
        isLive: boolean;
        startsInMinutes: number;
      }[]
    | null;
  announcements:
    | { id: string; title: string; courseTitle: string; importance: string; unread: boolean }[]
    | null;
  grading: { id: string; title: string; waitingDays: number }[] | null;
  feedback: { id: string; title: string; excerpt: string }[] | null;
  attendance: {
    overallPercent: number | null;
    atRisk: string[];
    courses: { courseTitle: string; percent: number }[];
  } | null;
  competency: { total: number; achieved: number; developing: number; percent: number } | null;
  shortcuts: { label: string; to: string }[] | null;
  saved: { lessonId: string; title: string; courseTitle: string }[] | null;
  recommended: { lessonId: string; title: string; courseTitle: string }[] | null;
  deadlines:
    | { kind: string; id: string; title: string; at: string; overdue: boolean; daysLeft: number }[]
    | null;
  outstanding:
    | { id: string; title: string; courseTitle: string; dueAt: string; overdue: boolean }[]
    | null;
};
const LABELS: Record<string, string> = {
  live: "Upcoming live classes",
  announcements: "Announcements",
  grading: "Waiting to be graded",
  feedback: "Recent feedback",
  attendance: "Attendance (30 days)",
  competency: "Competency progress",
  shortcuts: "Shortcuts",
  saved: "Saved lessons",
  recommended: "Up next",
  deadlines: "Deadlines",
  outstanding: "Outstanding work",
};
const KEYS = Object.keys(LABELS);
const SCALE = { normal: "text-sm", large: "text-base", xlarge: "text-lg" } as const;

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-line bg-white p-3" aria-label={title}>
      <h3 className="text-xs font-semibold uppercase text-ink/55">{title}</h3>
      <div className="mt-1">{children}</div>
    </section>
  );
}
const none = <p className="text-ink/50">Nothing here right now.</p>;

export default function StudentDashboardWidgets() {
  const [w, setW] = useState<W | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const load = useCallback(async () => {
    try {
      setW(await apiFetch<W>("/dashboard-widgets"));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load widgets.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function save(patch: Partial<W["prefs"]>) {
    try {
      await apiFetch("/dashboard-widgets/preferences", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    }
  }
  async function read(id: string) {
    try {
      await apiFetch(`/dashboard-widgets/announcements/${id}/read`, { method: "POST" });
      await load();
    } catch {
      /* non-critical */
    }
  }
  if (err)
    return (
      <p role="alert" className="text-sm text-red-700">
        {err}
      </p>
    );
  if (!w) return <p className="text-sm text-ink/50">Loading your widgets…</p>;
  const gap = w.prefs.density === "compact" ? "gap-2" : "gap-4";
  return (
    <div className={SCALE[w.prefs.textScale]}>
      <div className="mb-2 flex justify-end">
        <button className="text-xs underline" aria-expanded={edit} onClick={() => setEdit(!edit)}>
          Display settings
        </button>
      </div>
      {edit && (
        <fieldset className="mb-3 border border-line p-3 text-sm">
          <legend className="px-1 text-xs font-semibold">Show these widgets</legend>
          {KEYS.map((k) => (
            <label key={k} className="mr-3 inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={!w.prefs.hidden.includes(k)}
                onChange={() =>
                  void save({
                    hidden: w.prefs.hidden.includes(k)
                      ? w.prefs.hidden.filter((x) => x !== k)
                      : [...w.prefs.hidden, k],
                  })
                }
              />
              {LABELS[k]}
            </label>
          ))}
          <div className="mt-2 flex gap-4">
            <label>
              Spacing{" "}
              <select
                className="input"
                value={w.prefs.density}
                onChange={(e) => void save({ density: e.target.value as W["prefs"]["density"] })}
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </label>
            <label>
              Text size{" "}
              <select
                className="input"
                value={w.prefs.textScale}
                onChange={(e) =>
                  void save({ textScale: e.target.value as W["prefs"]["textScale"] })
                }
              >
                <option value="normal">Normal</option>
                <option value="large">Large</option>
                <option value="xlarge">Extra large</option>
              </select>
            </label>
          </div>
        </fieldset>
      )}
      <div className={`grid sm:grid-cols-2 xl:grid-cols-3 ${gap}`}>
        {w.live && (
          <Card title={LABELS.live}>
            {w.live.length ? (
              <ul>
                {w.live.map((l) => (
                  <li key={l.id}>
                    {l.isLive ? <strong className="text-red-700">LIVE · </strong> : null}
                    {l.title}{" "}
                    <span className="text-ink/50">
                      · {l.courseTitle} · {new Date(l.scheduledAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.announcements && (
          <Card title={LABELS.announcements}>
            {w.announcements.length ? (
              <ul>
                {w.announcements.map((a) => (
                  <li key={a.id}>
                    {a.unread && (
                      <span className="mr-1 font-semibold">
                        ●<span className="sr-only">Unread</span>
                      </span>
                    )}
                    {a.importance === "urgent" && (
                      <span className="mr-1 text-red-700">Urgent:</span>
                    )}
                    {a.title} <span className="text-ink/50">· {a.courseTitle}</span>
                    {a.unread && (
                      <button className="ml-2 text-xs underline" onClick={() => void read(a.id)}>
                        Mark read
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.grading && (
          <Card title={LABELS.grading}>
            {w.grading.length ? (
              <ul>
                {w.grading.map((g) => (
                  <li key={g.id}>
                    {g.title}{" "}
                    <span className="text-ink/50">
                      · {g.waitingDays} day{g.waitingDays === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.feedback && (
          <Card title={LABELS.feedback}>
            {w.feedback.length ? (
              <ul>
                {w.feedback.map((f) => (
                  <li key={f.id}>
                    <strong>{f.title}</strong>: {f.excerpt}
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.attendance && (
          <Card title={LABELS.attendance}>
            {w.attendance.overallPercent == null ? (
              none
            ) : (
              <>
                <p className="text-lg font-semibold">{w.attendance.overallPercent}%</p>
                {w.attendance.atRisk.length > 0 && (
                  <p className="text-amber-800">Below 75%: {w.attendance.atRisk.join(", ")}</p>
                )}
              </>
            )}
          </Card>
        )}
        {w.competency && (
          <Card title={LABELS.competency}>
            {w.competency.total === 0 ? (
              none
            ) : (
              <>
                <p className="text-lg font-semibold">
                  {w.competency.achieved} of {w.competency.total} achieved
                </p>
                <div
                  role="progressbar"
                  aria-valuenow={w.competency.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 bg-line"
                >
                  <div className="h-2 bg-navy" style={{ width: `${w.competency.percent}%` }} />
                </div>
              </>
            )}
          </Card>
        )}
        {w.shortcuts && (
          <Card title={LABELS.shortcuts}>
            <ul>
              {w.shortcuts.map((s) => (
                <li key={s.to}>
                  <Link className="underline" to={s.to}>
                    {s.label}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {w.saved && (
          <Card title={LABELS.saved}>
            {w.saved.length ? (
              <ul>
                {w.saved.map((s) => (
                  <li key={s.lessonId}>
                    <Link className="underline" to="/student/learning">
                      {s.title}
                    </Link>{" "}
                    <span className="text-ink/50">· {s.courseTitle}</span>
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.recommended && (
          <Card title={LABELS.recommended}>
            {w.recommended.length ? (
              <ul>
                {w.recommended.map((r) => (
                  <li key={r.lessonId}>
                    <Link className="underline" to="/student/learning">
                      {r.title}
                    </Link>{" "}
                    <span className="text-ink/50">· {r.courseTitle}</span>
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.deadlines && (
          <Card title={LABELS.deadlines}>
            {w.deadlines.length ? (
              <ul>
                {w.deadlines.map((d) => (
                  <li key={d.kind + d.id}>
                    {d.title}{" "}
                    <span className={d.overdue ? "text-red-700" : "text-ink/50"}>
                      · {d.overdue ? "overdue" : `${d.daysLeft} day${d.daysLeft === 1 ? "" : "s"}`}{" "}
                      · {d.kind}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
        {w.outstanding && (
          <Card title={LABELS.outstanding}>
            {w.outstanding.length ? (
              <ul>
                {w.outstanding.map((o) => (
                  <li key={o.id}>
                    {o.title}{" "}
                    <span className={o.overdue ? "text-red-700" : "text-ink/50"}>
                      · {o.courseTitle} · due {new Date(o.dueAt).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
