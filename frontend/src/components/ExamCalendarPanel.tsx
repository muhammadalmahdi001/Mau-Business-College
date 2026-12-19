import { useEffect, useState } from "react";
import { PortalSection, Badge } from "./portal/Primitives";
import { apiFetch } from "../lib/api";

// A10 (STU013) — the student's own examination calendar: dated assessments of the courses they can open.
type Entry = {
  assessmentId: string;
  title: string;
  type: string;
  courseTitle: string;
  startsAt: string | null;
  endsAt: string | null;
  durationMinutes: number | null;
  status: "upcoming" | "open" | "closed" | "done";
  daysUntil: number | null;
};
const tone = { upcoming: "neutral", open: "ok", closed: "warn", done: "ok" } as const;
const label = { upcoming: "Upcoming", open: "Open now", closed: "Closed", done: "Done" } as const;
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

export default function ExamCalendarPanel() {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<Entry[]>("/exams/calendar/mine")
      .then(setRows)
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load your exam calendar."),
      );
  }, []);
  return (
    <PortalSection title="Examination calendar">
      {error && (
        <p className="text-sm text-navy-dark" role="alert">
          {error}
        </p>
      )}
      {rows && rows.length === 0 && (
        <p className="text-sm text-ink/50">No dated assessments in your courses.</p>
      )}
      <ul className="divide-y divide-line">
        {rows?.map((e) => (
          <li key={e.assessmentId} className="flex items-start justify-between gap-3 py-3 text-sm">
            <div>
              <p className="font-medium">{e.title}</p>
              <p className="text-xs text-ink/50">
                {e.courseTitle} · {e.type.replace(/_/g, " ").toLowerCase()}
                {e.durationMinutes ? ` · ${e.durationMinutes} min` : ""}
              </p>
              <p className="text-xs text-ink/50">
                {when(e.startsAt)}
                {e.endsAt ? ` → ${when(e.endsAt)}` : ""}
              </p>
            </div>
            <div className="text-right">
              <Badge tone={tone[e.status]}>{label[e.status]}</Badge>
              {e.daysUntil != null && (
                <p className="mt-1 text-xs text-ink/50">
                  in {e.daysUntil} day{e.daysUntil === 1 ? "" : "s"}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </PortalSection>
  );
}
