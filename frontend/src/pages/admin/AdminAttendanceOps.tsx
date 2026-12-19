// A32 ATT003-005,008,010,012,013,020-024 — attendance operations console (trainers for their courses, registry for all).
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/attendance-ops", label: "Attendance operations" },
];
type Corr = {
  id: string;
  studentId: string;
  sessionDate: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  status: string;
};
type Exc = {
  id: string;
  studentId: string;
  fromDate: string;
  toDate: string;
  reasonCode: string;
  evidenceNote: string;
  status: string;
};
type Prev = {
  id: string;
  rowCount: number;
  okCount: number;
  errorCount: number;
  errors: { line: number; studentNumber: string; message: string }[];
};
type Hist = {
  id: string;
  studentId: string;
  sessionDate: string;
  fromStatus: string | null;
  toStatus: string;
  changedByEmail: string;
  source: string;
  createdAt: string;
};
type Policy = {
  lowPercent: number;
  criticalPercent: number;
  warnEnabled: boolean;
  warnCooldownDays: number;
  examMinPercent: number;
  certificateMinPercent: number;
  correctionWindowDays: number;
};
type Part = { studentId: string; name: string; points: number; events: number }[];
const send = (path: string, body: unknown, method = "POST") =>
  apiFetch(`/attendance-ops${path}`, { method, body: JSON.stringify(body) });
const ask = (q: string) => window.prompt(q) ?? "";
const iso = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toISOString() : "");

export default function AdminAttendanceOps() {
  const userName = useCurrentUserName();
  const [err, setErr] = useState<string | null>(null);
  const [cid, setCid] = useState("");
  const [corr, setCorr] = useState<Corr[]>([]);
  const [exc, setExc] = useState<Exc[]>([]);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [prev, setPrev] = useState<Prev | null>(null);
  const [hist, setHist] = useState<Hist[]>([]);
  const [part, setPart] = useState<Part | null>(null);
  const [csv, setCsv] = useState("");
  const [f, setF] = useState({
    date: "",
    studentId: "",
    status: "PRESENT",
    reason: "",
    from: "",
    to: "",
    reasonCode: "medical",
    kind: "practical",
    pKind: "question",
    points: "1",
    assessmentId: "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const load = useCallback(async () => {
    try {
      const q = cid ? `&courseId=${cid}` : "";
      const [c, x, p] = await Promise.all([
        apiFetch<Corr[]>(`/attendance-ops/corrections?status=pending${q}`),
        apiFetch<Exc[]>(`/attendance-ops/excuses?status=pending${q}`),
        apiFetch<Policy>("/attendance-ops/policy"),
      ]);
      setCorr(c);
      setExc(x);
      setPolicy(p);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, [cid]);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Attendance operations</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Course and session">
        <div className="grid gap-2 sm:grid-cols-3 text-sm">
          <label>
            Course ID
            <input className="input" value={cid} onChange={(e) => setCid(e.target.value)} />
          </label>
          <label>
            Session date
            <input type="date" className="input" value={f.date} onChange={set("date")} />
          </label>
          <label>
            Student ID
            <input className="input" value={f.studentId} onChange={set("studentId")} />
          </label>
          <label>
            Status
            <select className="input" value={f.status} onChange={set("status")}>
              {["PRESENT", "LATE", "ABSENT", "EXCUSED"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Reason / evidence
            <input className="input" value={f.reason} onChange={set("reason")} />
          </label>
          <label>
            Session kind
            <select className="input" value={f.kind} onChange={set("kind")}>
              {["lecture", "practical", "assessment", "workplace", "field_trip"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Excuse from
            <input type="date" className="input" value={f.from} onChange={set("from")} />
          </label>
          <label>
            Excuse to
            <input type="date" className="input" value={f.to} onChange={set("to")} />
          </label>
          <label>
            Excuse reason
            <select className="input" value={f.reasonCode} onChange={set("reasonCode")}>
              {["medical", "bereavement", "official_duty", "religious", "other"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Participation
            <select className="input" value={f.pKind} onChange={set("pKind")}>
              {[
                "question",
                "discussion",
                "hand_raise",
                "group_work",
                "lab_work",
                "presentation",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Points (1-5)
            <input className="input" value={f.points} onChange={set("points")} />
          </label>
          <label>
            Assessment ID
            <input className="input" value={f.assessmentId} onChange={set("assessmentId")} />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <button
            className="btn-primary"
            disabled={!cid}
            onClick={() =>
              void act(() =>
                send("/corrections", {
                  studentId: f.studentId,
                  courseId: cid,
                  sessionDate: iso(f.date),
                  toStatus: f.status,
                  reason: f.reason,
                }),
              )
            }
          >
            Request correction
          </button>
          <button
            className="btn-primary"
            disabled={!cid}
            onClick={() =>
              void act(() =>
                send("/excuses", {
                  studentId: f.studentId,
                  courseId: cid,
                  fromDate: iso(f.from),
                  toDate: iso(f.to),
                  reasonCode: f.reasonCode,
                  evidenceNote: f.reason,
                }),
              )
            }
          >
            Record excuse
          </button>
          <button
            className="btn-primary"
            disabled={!cid}
            onClick={() =>
              void act(() =>
                send("/sessions", {
                  courseId: cid,
                  sessionDate: iso(f.date),
                  kind: f.kind,
                  assessmentId: f.kind === "assessment" ? f.assessmentId : null,
                }),
              )
            }
          >
            Tag session
          </button>
          <button
            className="btn-primary"
            disabled={!f.assessmentId}
            onClick={() =>
              void act(async () => {
                const r = (await send(`/assessment-sync/${f.assessmentId}`, {})) as unknown as {
                  created: number;
                };
                window.alert(`${r.created} attendance record(s) created from the sitting.`);
              })
            }
          >
            Attendance from assessment
          </button>
          <button
            className="btn-primary"
            disabled={!cid}
            onClick={() =>
              void act(() =>
                send("/participation", {
                  studentId: f.studentId,
                  courseId: cid,
                  kind: f.pKind,
                  points: Number(f.points),
                }),
              )
            }
          >
            Log participation
          </button>
          <button
            className="btn-primary"
            disabled={!cid}
            onClick={() =>
              void act(async () => {
                const r = (await send(`/warnings/run/${cid}`, {})) as unknown as {
                  sent: unknown[];
                };
                window.alert(`${r.sent.length} warning(s) sent.`);
              })
            }
          >
            Send warnings
          </button>
          <button
            className="underline"
            disabled={!cid}
            onClick={() =>
              void act(async () =>
                setHist(
                  await apiFetch<Hist[]>(
                    `/attendance-ops/history?courseId=${cid}${f.studentId ? `&studentId=${f.studentId}` : ""}`,
                  ),
                ),
              )
            }
          >
            Change history
          </button>
          <button
            className="underline"
            disabled={!cid}
            onClick={() =>
              void act(async () =>
                setPart(await apiFetch<Part>(`/attendance-ops/participation/${cid}`)),
              )
            }
          >
            Participation summary
          </button>
        </div>
        {hist.length > 0 && (
          <ul className="mt-2 text-sm">
            {hist.map((h) => (
              <li key={h.id} className="border-b border-line py-1">
                {h.sessionDate.slice(0, 10)} · {h.studentId} · {h.fromStatus ?? "new"} →{" "}
                {h.toStatus} · {h.source} · {h.changedByEmail}
              </li>
            ))}
          </ul>
        )}
        {part && (
          <ul className="mt-2 text-sm">
            {part.map((p) => (
              <li key={p.studentId} className="border-b border-line py-1">
                {p.name} · {p.points} points · {p.events} event(s)
              </li>
            ))}
            {part.length === 0 && <li className="text-ink/50">No participation logged.</li>}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="Import a session (CSV: student number, status, minutes late, note)">
        <textarea
          aria-label="Csv"
          className="input h-24 w-full"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          placeholder={"student number,status,minutes late,note\nS001,present,,\nS002,late,12,Bus"}
        />
        <div className="mt-2 flex gap-3 text-sm">
          <button
            className="btn-primary"
            disabled={!cid || !f.date || !csv}
            onClick={() =>
              void act(async () =>
                setPrev(
                  await apiFetch<Prev>("/attendance-ops/imports/preview", {
                    method: "POST",
                    body: JSON.stringify({ courseId: cid, sessionDate: iso(f.date), csv }),
                  }),
                ),
              )
            }
          >
            Preview
          </button>
          {prev && prev.okCount > 0 && (
            <button
              className="btn-primary"
              onClick={() =>
                void act(async () => {
                  await send(`/imports/${prev.id}/commit`, { allowPartial: prev.errorCount > 0 });
                  setPrev(null);
                  setCsv("");
                })
              }
            >
              Apply {prev.okCount} valid row(s)
            </button>
          )}
        </div>
        {prev && (
          <div className="mt-2 text-sm">
            <p>
              {prev.rowCount} rows · {prev.okCount} valid · {prev.errorCount} with errors
            </p>
            <ul>
              {prev.errors.map((e) => (
                <li key={e.line} className="border-b border-line py-1">
                  Line {e.line} {e.studentNumber} — {e.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PortalSection>
      <PortalSection title="Waiting for a decision">
        <ul className="text-sm">
          {corr.map((c) => (
            <li key={c.id} className="border-b border-line py-1">
              Correction {c.sessionDate.slice(0, 10)} · {c.fromStatus ?? "no record"} → {c.toStatus}{" "}
              · {c.reason}
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(() => send(`/corrections/${c.id}/decide`, { approve: true }))
                }
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() =>
                      send(`/corrections/${c.id}/decide`, { approve: false, note: n }),
                    );
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {exc.map((x) => (
            <li key={x.id} className="border-b border-line py-1">
              Excuse {x.fromDate.slice(0, 10)} to {x.toDate.slice(0, 10)} · {x.reasonCode} ·{" "}
              {x.evidenceNote}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/excuses/${x.id}/decide`, { approve: true }))}
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() => send(`/excuses/${x.id}/decide`, { approve: false, note: n }));
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {corr.length + exc.length === 0 && <li className="text-ink/50">Nothing waiting.</li>}
        </ul>
      </PortalSection>
      {policy && (
        <PortalSection title="Attendance policy">
          <div className="grid gap-1 text-sm">
            {(
              [
                "lowPercent",
                "criticalPercent",
                "warnCooldownDays",
                "examMinPercent",
                "certificateMinPercent",
                "correctionWindowDays",
              ] as const
            ).map((k) => (
              <label key={k}>
                {k.replace(/([A-Z])/g, " $1").toLowerCase()}{" "}
                <input
                  type="number"
                  className="input w-24"
                  defaultValue={policy[k]}
                  onBlur={(e) =>
                    void act(() =>
                      send("/policy", { ...policy, [k]: Number(e.target.value) }, "PUT"),
                    )
                  }
                />
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={policy.warnEnabled}
                onChange={(e) =>
                  void act(() =>
                    send("/policy", { ...policy, warnEnabled: e.target.checked }, "PUT"),
                  )
                }
              />{" "}
              send warnings to students{" "}
              <Badge tone={policy.warnEnabled ? "ok" : "neutral"}>
                {policy.warnEnabled ? "on" : "off"}
              </Badge>
            </label>
          </div>
        </PortalSection>
      )}
    </PortalShell>
  );
}
