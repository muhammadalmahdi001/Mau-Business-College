// A31 ANA018/019/029-033/035/045 — compare cohorts or courses with filters; thresholds; access log.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

type M = {
  students: number;
  completionRate: number | null;
  avgScorePercent: number | null;
  attendancePercent: number | null;
  completed: number;
  failed: number;
  withdrawn: number;
  inProgress: number;
};
type G = { key: string; label: string; n: number; metrics: M; flags: string[] };
type Res = {
  groups: G[];
  hiddenSmallGroups: number;
  thresholds: T;
  spread: Record<
    string,
    { best: { label: string; v: number }; worst: { label: string; v: number }; gap: number } | null
  >;
};
type T = {
  minGroupSize: number;
  lowAttendancePercent: number;
  atRiskScorePercent: number;
  lowCompletionPercent: number;
};
type Opts = {
  programmes: { id: string; name: string }[];
  units: { id: string; title: string; programmeId: string }[];
  intakes: string[];
};
type Log = { id: string; who: string; role: string; view: string; at: string; groupsShown: number };
const FLAG: Record<string, string> = {
  low_attendance: "Low attendance",
  at_risk_scores: "At-risk scores",
  low_completion: "Low completion",
};
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/analytics-compare", label: "Compare cohorts and courses" },
];

export default function AdminAnalyticsCompare() {
  const userName = useCurrentUserName();
  const [view, setView] = useState<"cohorts" | "courses">("cohorts");
  const [f, setF] = useState({ from: "", to: "", programmeId: "", unitId: "", intake: "" });
  const [opts, setOpts] = useState<Opts | null>(null);
  const [res, setRes] = useState<Res | null>(null);
  const [th, setTh] = useState<Partial<Record<keyof T, string>>>({});
  const [log, setLog] = useState<Log[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<Opts>("/analytics-compare/options")
      .then(setOpts)
      .catch((e) => setErr(e instanceof Error ? e.message : "Could not load filters."));
    apiFetch<Log[]>("/analytics-compare/access-log")
      .then(setLog)
      .catch(() => setLog([]));
  }, []);
  const run = useCallback(async () => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    try {
      setRes(await apiFetch<Res>(`/analytics-compare/${view}${q ? `?${q}` : ""}`));
      setErr(null);
    } catch (e) {
      setRes(null);
      setErr(e instanceof Error ? e.message : "Could not compare.");
    }
  }, [f, view]);
  useEffect(() => {
    void run();
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  async function saveTh() {
    try {
      await apiFetch("/analytics-compare/thresholds", {
        method: "PUT",
        body: JSON.stringify(
          Object.fromEntries(
            Object.entries(th)
              .filter(([, v]) => v !== "")
              .map(([k, v]) => [k, Number(v)]),
          ),
        ),
      });
      setMsg("Thresholds saved.");
      setTh({});
      await run();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    }
  }
  const units = opts?.units.filter((u) => !f.programmeId || u.programmeId === f.programmeId) ?? [];
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Compare cohorts and courses</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {msg && (
        <p role="status" className="mt-2 text-sm text-green-800">
          {msg}
        </p>
      )}
      <PortalSection title="Filters">
        <div role="tablist" className="mb-2 flex gap-2 text-sm">
          {(["cohorts", "courses"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              className={view === v ? "font-semibold underline" : ""}
              onClick={() => setView(v)}
            >
              {v === "cohorts" ? "By cohort (intake)" : "By course"}
            </button>
          ))}
        </div>
        <form
          className="grid gap-2 text-sm sm:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <label>
            From
            <input
              type="date"
              className="input"
              value={f.from}
              onChange={(e) => setF({ ...f, from: e.target.value })}
            />
          </label>
          <label>
            To
            <input
              type="date"
              className="input"
              value={f.to}
              onChange={(e) => setF({ ...f, to: e.target.value })}
            />
          </label>
          <label>
            Programme
            <select
              className="input"
              value={f.programmeId}
              onChange={(e) => setF({ ...f, programmeId: e.target.value, unitId: "" })}
            >
              <option value="">All</option>
              {opts?.programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Unit
            <select
              className="input"
              value={f.unitId}
              onChange={(e) => setF({ ...f, unitId: e.target.value })}
            >
              <option value="">All</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cohort
            <select
              className="input"
              value={f.intake}
              onChange={(e) => setF({ ...f, intake: e.target.value })}
            >
              <option value="">All</option>
              {opts?.intakes.map((i) => <option key={i}>{i}</option>)}
            </select>
          </label>
          <button className="btn-primary sm:col-span-5">Apply filters</button>
        </form>
      </PortalSection>
      {res && (
        <PortalSection
          title={`Results — groups under ${res.thresholds.minGroupSize} students are not shown`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th>{view === "cohorts" ? "Cohort" : "Course"}</th>
                  <th>Students</th>
                  <th>Completion</th>
                  <th>Avg score</th>
                  <th>Attendance</th>
                  <th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {res.groups.map((g) => (
                  <tr key={g.key} className="border-t border-line">
                    <td>{g.label}</td>
                    <td>{g.n}</td>
                    <td>{pct(g.metrics.completionRate)}</td>
                    <td>{pct(g.metrics.avgScorePercent)}</td>
                    <td>{pct(g.metrics.attendancePercent)}</td>
                    <td>
                      {g.flags.map((x) => (
                        <Badge key={x} tone="warn">
                          {FLAG[x]}
                        </Badge>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.groups.length === 0 && (
            <p className="text-sm text-ink/50">
              No group is large enough to show for these filters.
            </p>
          )}
          {res.hiddenSmallGroups > 0 && (
            <p className="mt-1 text-xs text-ink/60">
              {res.hiddenSmallGroups} small group{res.hiddenSmallGroups === 1 ? "" : "s"} hidden to
              protect privacy.
            </p>
          )}
          {res.spread.completion && (
            <p className="mt-1 text-xs">
              Completion gap: {res.spread.completion.gap} points ({res.spread.completion.best.label}{" "}
              highest, {res.spread.completion.worst.label} lowest).
            </p>
          )}
        </PortalSection>
      )}
      <PortalSection title="Thresholds">
        <div className="flex flex-wrap items-end gap-2 text-sm">
          {(
            [
              ["minGroupSize", "Smallest group shown"],
              ["lowAttendancePercent", "Low attendance %"],
              ["atRiskScorePercent", "At-risk score %"],
              ["lowCompletionPercent", "Low completion %"],
            ] as [keyof T, string][]
          ).map(([k, l]) => (
            <label key={k}>
              {l}
              <input
                type="number"
                className="input w-28"
                placeholder={String(res?.thresholds[k] ?? "")}
                value={th[k] ?? ""}
                onChange={(e) => setTh({ ...th, [k]: e.target.value })}
              />
            </label>
          ))}
          <button className="btn-secondary" onClick={() => void saveTh()}>
            Save
          </button>
        </div>
      </PortalSection>
      {log.length > 0 && (
        <PortalSection title="Who has looked at these views (30 days)">
          <ul className="text-sm">
            {log.slice(0, 30).map((l) => (
              <li key={l.id}>
                {new Date(l.at).toLocaleString()} · {l.who} ({l.role}) · {l.view}
              </li>
            ))}
          </ul>
        </PortalSection>
      )}
    </PortalShell>
  );
}
