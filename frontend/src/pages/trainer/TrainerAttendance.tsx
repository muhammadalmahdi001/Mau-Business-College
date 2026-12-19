import { useEffect, useMemo, useState } from "react";
import RelatedTools from "../../components/portal/RelatedTools";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge, StatCard } from "../../components/portal/Primitives";
import { CoursePicker, RosterStudent } from "../../components/portal/TrainerPickers";
import { apiFetch, downloadFrom, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

type Status = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";
const STATUS_LABEL: Record<Status, string> = {
  PRESENT: "Present",
  LATE: "Late",
  ABSENT: "Absent",
  EXCUSED: "Excused",
};
type Band = "ok" | "warn" | "critical" | null;

type Record_ = {
  studentId: string;
  sessionDate: string;
  present: boolean;
  status: Status;
  note: string | null;
  minutesLate: number | null;
};
type Summary = {
  sessionCount: number;
  belowThreshold: number;
  overall: { rate: number | null };
  students: { studentId: string; rate: number | null; sessions: number; band: Band }[];
};
type Analytics = {
  trend: { date: string; rate: number | null; sessions: number }[];
  absenceStreaks: { studentId: string; fullName: string; streak: number }[];
  lastSessionChange: number | null;
};
type Entry = { status: Status; note: string; minutesLate: string };

const tone = (b: Band) =>
  b === "ok" ? "ok" : b === "warn" ? "warn" : b === "critical" ? "danger" : "neutral";

// ATT002/006/007 — mark attendance from the course's real roster with four statuses (present, late, absent, excused),
// minutes late and a note, pre-filled with anything already recorded for that date. ATT011/014/015/025/017 — the
// per-student percentage, the course summary, the trend and absence runs, and CSV export all come from the server so
// this page, the student's page, the alerts and the exports always agree.
export default function TrainerAttendance() {
  const userName = useCurrentUserName();
  const [courseId, setCourseId] = useState("");
  const [sessionDate, setSessionDate] = useState(new Date().toISOString().slice(0, 10));
  const [roster, setRoster] = useState<RosterStudent[] | null>(null);
  const [history, setHistory] = useState<Record_[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadFigures(id: string) {
    const [h, s, a] = await Promise.all([
      apiFetch<Record_[]>(`/attendance/course/${id}`),
      apiFetch<Summary>(`/attendance/course/${id}/summary`),
      apiFetch<Analytics>(`/attendance/course/${id}/analytics`),
    ]);
    setHistory(h);
    setSummary(s);
    setAnalytics(a);
  }

  useEffect(() => {
    setRoster(null);
    setHistory([]);
    setSummary(null);
    setAnalytics(null);
    setSaved(null);
    setError(null);
    if (!courseId) return;
    let cancelled = false;
    Promise.all([
      apiFetch<RosterStudent[]>(`/trainer-self/roster/${courseId}`),
      loadFigures(courseId),
    ])
      .then(([r]) => {
        if (!cancelled) setRoster(r);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the class.");
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  // Pre-fill from what's already recorded for the chosen date; everyone else starts as present.
  useEffect(() => {
    if (!roster) return;
    const forDay = new Map(
      history
        .filter((h) => h.sessionDate.slice(0, 10) === sessionDate)
        .map((h) => [h.studentId, h]),
    );
    const next: Record<string, Entry> = {};
    for (const s of roster) {
      const h = forDay.get(s.studentId);
      next[s.studentId] = h
        ? {
            status: h.status,
            note: h.note ?? "",
            minutesLate: h.minutesLate ? String(h.minutesLate) : "",
          }
        : { status: "PRESENT", note: "", minutesLate: "" };
    }
    setEntries(next);
    setSaved(null);
  }, [roster, history, sessionDate]);

  const alreadyRecorded = history.some((h) => h.sessionDate.slice(0, 10) === sessionDate);
  const rateBy = useMemo(
    () => new Map((summary?.students ?? []).map((s) => [s.studentId, s])),
    [summary],
  );
  const set = (id: string, patch: Partial<Entry>) =>
    setEntries((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const setAll = (status: Status) =>
    roster &&
    setEntries(
      Object.fromEntries(
        roster.map((s) => [
          s.studentId,
          { status, note: entries[s.studentId]?.note ?? "", minutesLate: "" },
        ]),
      ),
    );

  async function save() {
    if (!roster || roster.length === 0) return;
    setError(null);
    setSaved(null);
    setSaving(true);
    try {
      const out = await apiFetch<{ count: number; corrected: number }>("/attendance/mark", {
        method: "POST",
        body: JSON.stringify({
          courseId,
          sessionDate: new Date(`${sessionDate}T00:00:00.000Z`).toISOString(),
          records: roster.map((s) => {
            const e = entries[s.studentId] ?? {
              status: "PRESENT" as Status,
              note: "",
              minutesLate: "",
            };
            const mins = e.status === "LATE" && e.minutesLate ? Number(e.minutesLate) : null;
            return {
              studentId: s.studentId,
              status: e.status,
              note: e.note.trim() || null,
              minutesLate: mins,
            };
          }),
        }),
      });
      setSaved(
        `Attendance saved for ${out.count} student(s)${out.corrected ? `; ${out.corrected} corrected` : ""}.`,
      );
      await loadFigures(courseId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save attendance.");
    } finally {
      setSaving(false);
    }
  }

  async function exportCsv(kind: "records" | "summary") {
    setError(null);
    try {
      await downloadFrom(
        `/attendance/course/${courseId}/export.csv?kind=${kind}`,
        `attendance-${kind}.csv`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export.");
    }
  }

  const counts = useMemo(() => {
    const c: Record<Status, number> = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    for (const s of roster ?? []) c[entries[s.studentId]?.status ?? "PRESENT"]++;
    return c;
  }, [roster, entries]);

  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Mark attendance</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Choose a course and a date; your class list loads automatically. Everyone starts as present
        — change the status for anyone who was late, absent or excused (an excused session isn't
        held against the student). Re-saving the same date corrects it. For online classes, Live
        Teaching can pre-fill this from who actually joined.
      </p>

      <div className="mt-6 grid max-w-2xl gap-4 sm:grid-cols-2">
        <CoursePicker value={courseId} onChange={setCourseId} />
        <label className="block">
          <span className="text-sm font-medium text-ink/80">Session date</span>
          <input
            type="date"
            value={sessionDate}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setSessionDate(e.target.value)}
            className="input mt-1.5"
          />
        </label>
      </div>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}
      {courseId && roster && roster.length === 0 && (
        <p className="mt-6 text-sm text-ink/50">No students are enrolled in this course yet.</p>
      )}

      {summary && summary.sessionCount > 0 && (
        <div className="mt-6 grid max-w-3xl gap-4 sm:grid-cols-3">
          <StatCard label="Sessions recorded" value={summary.sessionCount} />
          <StatCard
            label="Class attendance"
            value={summary.overall.rate === null ? "—" : `${summary.overall.rate}%`}
            hint={
              analytics?.lastSessionChange == null
                ? undefined
                : `${analytics.lastSessionChange >= 0 ? "+" : ""}${analytics.lastSessionChange} pts since the previous session`
            }
          />
          <StatCard label="Students below 75%" value={summary.belowThreshold} />
        </div>
      )}

      {roster && roster.length > 0 && (
        <div className="mt-6 max-w-4xl">
          <PortalSection
            title={`Class list (${counts.PRESENT} present, ${counts.LATE} late, ${counts.ABSENT} absent, ${counts.EXCUSED} excused)`}
            action={
              <div className="flex gap-3 text-xs">
                <button
                  type="button"
                  className="text-navy underline decoration-dotted"
                  onClick={() => setAll("PRESENT")}
                >
                  All present
                </button>
                <button
                  type="button"
                  className="text-navy underline decoration-dotted"
                  onClick={() => setAll("ABSENT")}
                >
                  All absent
                </button>
              </div>
            }
          >
            {alreadyRecorded && (
              <p className="mb-3 text-xs text-ink/50">
                Attendance for this date is already recorded — saving will update it.
              </p>
            )}
            <ul className="divide-y divide-line">
              {roster.map((s) => {
                const r = rateBy.get(s.studentId);
                const e = entries[s.studentId] ?? {
                  status: "PRESENT" as Status,
                  note: "",
                  minutesLate: "",
                };
                return (
                  <li
                    key={s.studentId}
                    className="grid gap-2 py-2.5 text-sm sm:grid-cols-[1fr_auto]"
                  >
                    <span>
                      {s.fullName}
                      {s.studentNumber && (
                        <span className="ml-2 font-mono text-xs text-ink/45">
                          {s.studentNumber}
                        </span>
                      )}
                      {r && r.rate !== null && (
                        <span className="ml-3">
                          <Badge tone={tone(r.band)}>
                            {r.rate}% over {r.sessions} session(s)
                          </Badge>
                        </span>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Status for ${s.fullName}`}
                        className="input !py-1"
                        value={e.status}
                        onChange={(ev) => set(s.studentId, { status: ev.target.value as Status })}
                      >
                        {(Object.keys(STATUS_LABEL) as Status[]).map((k) => (
                          <option key={k} value={k}>
                            {STATUS_LABEL[k]}
                          </option>
                        ))}
                      </select>
                      {e.status === "LATE" && (
                        <input
                          aria-label={`Minutes late for ${s.fullName}`}
                          type="number"
                          min={1}
                          max={600}
                          placeholder="min late"
                          className="input !w-24 !py-1"
                          value={e.minutesLate}
                          onChange={(ev) => set(s.studentId, { minutesLate: ev.target.value })}
                        />
                      )}
                      <input
                        aria-label={`Note for ${s.fullName}`}
                        maxLength={500}
                        placeholder="Note (optional)"
                        className="input !w-44 !py-1"
                        value={e.note}
                        onChange={(ev) => set(s.studentId, { note: ev.target.value })}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          </PortalSection>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button type="button" onClick={save} disabled={saving} className="btn-primary">
              {saving ? "Saving…" : "Save attendance"}
            </button>
            <button
              type="button"
              onClick={() => void exportCsv("records")}
              className="text-xs text-navy underline decoration-dotted"
            >
              Download all records (CSV)
            </button>
            <button
              type="button"
              onClick={() => void exportCsv("summary")}
              className="text-xs text-navy underline decoration-dotted"
            >
              Download per-student summary (CSV)
            </button>
            {saved && <p className="text-xs text-forest">{saved}</p>}
          </div>
        </div>
      )}

      {analytics && analytics.trend.length > 0 && (
        <div className="mt-8 grid max-w-4xl gap-6 md:grid-cols-2">
          <PortalSection title="Attendance by session">
            <ul className="divide-y divide-line text-sm">
              {[...analytics.trend]
                .reverse()
                .slice(0, 10)
                .map((t) => (
                  <li key={t.date} className="flex items-center justify-between py-2">
                    <span>
                      {new Date(`${t.date}T00:00:00Z`).toLocaleDateString(undefined, {
                        timeZone: "UTC",
                      })}
                    </span>
                    <span className="font-mono text-xs">
                      {t.rate === null ? "—" : `${t.rate}%`}{" "}
                      <span className="text-ink/40">({t.sessions} marked)</span>
                    </span>
                  </li>
                ))}
            </ul>
          </PortalSection>
          <PortalSection title="Missing sessions in a row">
            {analytics.absenceStreaks.length === 0 ? (
              <p className="text-sm text-ink/50">
                No student has missed two or more recent sessions in a row.
              </p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {analytics.absenceStreaks.map((a) => (
                  <li key={a.studentId} className="flex items-center justify-between py-2">
                    <span>{a.fullName}</span>
                    <Badge tone={a.streak >= 3 ? "danger" : "warn"}>{a.streak} in a row</Badge>
                  </li>
                ))}
              </ul>
            )}
          </PortalSection>
        </div>
      )}
      <RelatedTools area="attendance" />
    </PortalShell>
  );
}
