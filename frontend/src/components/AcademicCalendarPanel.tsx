import { useEffect, useMemo, useState } from "react";
import { PortalSection, Badge } from "./portal/Primitives";
import { apiFetch } from "../lib/api";
import { CalEvent, EVENT_TYPE_LABELS, formatEventDate, splitEvents } from "../lib/calendarEvents";

// LMS006 — read-only institution calendar for learners and trainers (admins edit it in AdminAcademicCalendar).
export default function AcademicCalendarPanel() {
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);

  useEffect(() => {
    apiFetch<CalEvent[]>("/academic-calendar")
      .then(setEvents)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load the academic calendar."),
      );
  }, []);

  const { current, upcoming, past } = useMemo(() => splitEvents(events ?? []), [events]);
  const row = (e: CalEvent, tone: "ok" | "neutral") => (
    <li key={e.id} className="py-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">{e.title}</span>
        <Badge tone={tone}>{EVENT_TYPE_LABELS[e.type] ?? e.type}</Badge>
      </div>
      <p className="text-xs text-ink/45">
        {formatEventDate(e.startDate)} – {formatEventDate(e.endDate)}
      </p>
      {e.description && <p className="mt-1 text-xs text-ink/60">{e.description}</p>}
    </li>
  );

  return (
    <PortalSection title="Academic calendar">
      {error && <p className="text-sm text-navy-dark">{error}</p>}
      {events && events.length === 0 && (
        <p className="text-sm text-ink/50">No dates have been published yet.</p>
      )}
      {current.length > 0 && (
        <>
          <h3 className="eyebrow">Happening now</h3>
          <ul className="divide-y divide-line">{current.map((e) => row(e, "ok"))}</ul>
        </>
      )}
      {upcoming.length > 0 && (
        <>
          <h3 className="eyebrow mt-4">Coming up</h3>
          <ul className="divide-y divide-line">{upcoming.map((e) => row(e, "neutral"))}</ul>
        </>
      )}
      {past.length > 0 && (
        <div className="mt-4">
          <button
            onClick={() => setShowPast((v) => !v)}
            className="text-xs font-medium text-forest hover:underline"
          >
            {showPast ? "Hide" : "Show"} past dates ({past.length})
          </button>
          {showPast && (
            <ul className="divide-y divide-line">{past.map((e) => row(e, "neutral"))}</ul>
          )}
        </div>
      )}
    </PortalSection>
  );
}
