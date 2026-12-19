import { useEffect, useState } from "react";
import { EmptyState } from "../../components/portal/StateViews";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, downloadFrom, useCurrentUserName } from "../../lib/api";
import AcademicCalendarPanel from "../../components/AcademicCalendarPanel";
import CalendarTools from "../../components/portal/CalendarTools"; // A40 CAL
import ExamCalendarPanel from "../../components/ExamCalendarPanel";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/profile", label: "My Profile" },
  { to: "/student/id-card", label: "Digital ID" },
  { to: "/student/roadmap", label: "Programme Roadmap" },
  { to: "/student/courses", label: "My Courses" },
  { to: "/student/assignments", label: "Assignment Centre" },
  { to: "/student/exams", label: "Assessment Centre" },
  { to: "/student/alerts", label: "Academic Alerts" },
  { to: "/student/notebook", label: "Knowledge Notebook" },
  { to: "/student/portfolio", label: "Digital Portfolio" },
  { to: "/student/advisor", label: "AI Study Advisor" },
  { to: "/student/letters", label: "Official Letters" },
  { to: "/student/receipts", label: "Payment Receipts" },
  { to: "/student/research", label: "Research Workspace" },
  { to: "/student/messages", label: "Messages & Office Hours" },
  { to: "/student/forums", label: "Discussion Forums" },
  { to: "/student/timetable", label: "Timetable" },
  { to: "/student/attendance", label: "Attendance" },
  { to: "/student/achievements", label: "Achievements" },
  { to: "/student/library", label: "Digital Library" },
  { to: "/student/tutor", label: "AI Tutor" },
  { to: "/student/career", label: "Career Services" },
  { to: "/student/job-matches", label: "Job Matches" },
  { to: "/student/simulation", label: "Business Simulation Lab" },
  { to: "/student/virtual-lab", label: "Virtual Business Lab" },
  { to: "/student/viva", label: "AI Viva Practice" },
  { to: "/student/passport", label: "Competency Passport" },
  { to: "/student/grades", label: "Grades & Transcript" },
  { to: "/student/appeals", label: "Appeals" },
  { to: "/student/fees", label: "Fees" },
  { to: "/student/attachment", label: "Industrial Attachment" },
  { to: "/student/graduation", label: "Graduation Status" },
  { to: "/student/wellbeing", label: "Counselling & Support" },
  { to: "/student/events", label: "Clubs & Events" },
  { to: "/student/support", label: "Support" },
  { to: "/student/accessibility", label: "Accessibility Settings" },
  { to: "/student/credit-transfer", label: "Credit Transfer" },
  { to: "/student/tutor-sessions", label: "Tutor Session History" },
];

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type AgendaItem = {
  id: string;
  kind: "class" | "live_class" | "deadline" | "exam" | "academic";
  title: string;
  courseTitle: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  detail: string | null;
  done?: boolean;
};
const KIND_LABEL: Record<AgendaItem["kind"], string> = {
  class: "Class",
  live_class: "Online class",
  deadline: "Deadline",
  exam: "Exam",
  academic: "College date",
};
const KIND_TONE = {
  class: "neutral",
  live_class: "ok",
  deadline: "warn",
  exam: "danger",
  academic: "neutral",
} as const;
const dayKey = (i: AgendaItem) =>
  i.allDay ? i.startsAt.slice(0, 10) : new Date(i.startsAt).toLocaleDateString("en-CA");
const dayLabel = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

// CAL002/003/005/024 — everything coming up in one list (classes, online classes, deadlines with your own extension applied,
// exams, college dates) for the next 30 days, plus the calendar-app export of the same things.
function Agenda() {
  const [items, setItems] = useState<AgendaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<{ items: AgendaItem[] }>("/timetable/agenda?days=30")
      .then((r) => setItems(r.items))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load your calendar."));
  }, []);
  const days = new Map<string, AgendaItem[]>();
  for (const i of items ?? []) days.set(dayKey(i), [...(days.get(dayKey(i)) ?? []), i]);
  return (
    <PortalSection
      title="Coming up (next 30 days)"
      action={
        <button
          type="button"
          className="text-xs text-navy underline decoration-dotted"
          onClick={() =>
            void downloadFrom("/self/calendar.ics", "calendar.ics").catch((e) =>
              setError(e instanceof Error ? e.message : "Could not export."),
            )
          }
        >
          Add to my calendar app (.ics)
        </button>
      }
    >
      {error && (
        <p className="text-sm text-navy-dark" role="alert">
          {error}
        </p>
      )}
      {items && items.length === 0 && (
        <p className="text-sm text-ink/50">Nothing scheduled in the next 30 days.</p>
      )}
      {[...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, list]) => (
          <div key={key} className="mb-4">
            <p className="text-xs font-medium uppercase tracking-wide text-ink/50">
              {dayLabel(key)}
            </p>
            <ul className="mt-1 divide-y divide-line">
              {list.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div>
                    <p className={i.done ? "text-ink/45 line-through" : "font-medium"}>{i.title}</p>
                    <p className="text-xs text-ink/50">
                      {i.allDay
                        ? "All day"
                        : `${clock(i.startsAt)}${i.endsAt ? `–${clock(i.endsAt)}` : ""}`}
                      {i.courseTitle && i.kind !== "class" ? ` · ${i.courseTitle}` : ""}
                      {i.detail ? ` · ${i.detail}` : ""}
                    </p>
                  </div>
                  <Badge tone={KIND_TONE[i.kind]}>{KIND_LABEL[i.kind]}</Badge>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </PortalSection>
  );
}

type Entry = {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  mode: string;
  course: { title: string };
};

export default function StudentTimetable() {
  const userName = useCurrentUserName();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Entry[]>("/timetable/mine")
      .then(setEntries)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load your timetable."),
      );
  }, []);

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Timetable</h1>
      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}

      <div className="mt-8">
        <CalendarTools />
      </div>
      <div className="mt-6">
        <Agenda />
      </div>

      <div className="mt-6">
        <PortalSection title="Weekly schedule">
          {entries && entries.length === 0 && (
            <EmptyState
              title="No sessions scheduled yet."
              hint="Sessions appear once your timetable is published for the semester."
            />
          )}
          <ul className="divide-y divide-line">
            {entries?.map((e) => (
              <li key={e.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium">{e.course.title}</p>
                  <p className="text-xs text-ink/45">
                    {dayNames[e.dayOfWeek]} · {e.startTime}–{e.endTime}
                  </p>
                </div>
                <span className="font-mono text-xs uppercase text-ink/40">
                  {e.mode.replace("_", " ")}
                </span>
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
      <div className="mt-6">
        <ExamCalendarPanel />
      </div>
      <div className="mt-6">
        <AcademicCalendarPanel />
      </div>
    </PortalShell>
  );
}
