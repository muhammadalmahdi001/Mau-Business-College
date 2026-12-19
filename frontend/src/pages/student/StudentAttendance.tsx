import { useEffect, useState } from "react";
import RelatedTools from "../../components/portal/RelatedTools";
import { EmptyState } from "../../components/portal/StateViews";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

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

type Status = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";
type Record_ = {
  id: string;
  courseId: string;
  sessionDate: string;
  present: boolean;
  status: Status;
  note: string | null;
  minutesLate: number | null;
  course: { title: string };
};
type Band = "ok" | "warn" | "critical" | null;
type Figure = {
  sessions: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number | null;
  band: Band;
};
type Summary = { overall: Figure; courses: (Figure & { courseId: string; courseTitle: string })[] };

const tone = (b: Band) =>
  b === "ok" ? "ok" : b === "warn" ? "warn" : b === "critical" ? "danger" : "neutral";
const label: Record<Status, string> = {
  PRESENT: "Present",
  LATE: "Late",
  ABSENT: "Absent",
  EXCUSED: "Excused",
};
const statusTone = (s: Status) =>
  s === "PRESENT" ? "ok" : s === "LATE" || s === "EXCUSED" ? "warn" : "danger";

// ATT011/016 — the percentage and the per-course figures come from the server (late counts as attended, excused sessions
// aren't held against you), so this page agrees with your alerts and your trainer's report.
export default function StudentAttendance() {
  const userName = useCurrentUserName();
  const [records, setRecords] = useState<Record_[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Summary>("/attendance/mine/summary")
      .then(setSummary)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load your attendance."),
      );
  }, []);
  useEffect(() => {
    setRecords(null);
    apiFetch<Record_[]>(
      `/attendance/mine${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ""}`,
    )
      .then(setRecords)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load your attendance."),
      );
  }, [courseId]);

  const shown = courseId
    ? (summary?.courses.find((c) => c.courseId === courseId) ?? null)
    : (summary?.overall ?? null);

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl">Attendance</h1>
        {shown && shown.rate !== null && (
          <p className="font-mono text-sm text-navy">{shown.rate}% attendance</p>
        )}
      </div>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}

      {summary && summary.courses.length > 0 && (
        <div className="mt-6">
          <PortalSection title="By course">
            <ul className="divide-y divide-line text-sm">
              {summary.courses.map((c) => (
                <li key={c.courseId} className="flex items-center justify-between py-2.5">
                  <button
                    type="button"
                    className={`text-left ${courseId === c.courseId ? "font-medium text-navy" : ""}`}
                    onClick={() => setCourseId(courseId === c.courseId ? "" : c.courseId)}
                  >
                    {c.courseTitle}
                    <span className="ml-2 text-xs text-ink/45">
                      {c.present} present · {c.late} late · {c.absent} absent · {c.excused} excused
                    </span>
                  </button>
                  <Badge tone={tone(c.band)}>
                    {c.rate === null ? "no counted sessions" : `${c.rate}%`}
                  </Badge>
                </li>
              ))}
            </ul>
            {courseId && (
              <button
                type="button"
                className="mt-3 text-xs text-navy underline decoration-dotted"
                onClick={() => setCourseId("")}
              >
                Show every course
              </button>
            )}
          </PortalSection>
        </div>
      )}

      <div className="mt-8">
        <PortalSection title="Session history">
          {records && records.length === 0 && (
            <EmptyState
              title="No sessions recorded yet."
              hint="Attendance appears here after your trainer takes the register."
            />
          )}
          <ul className="divide-y divide-line">
            {records?.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p>{r.course.title}</p>
                  <p className="text-xs text-ink/45">
                    {new Date(r.sessionDate).toLocaleDateString(undefined, { timeZone: "UTC" })}
                    {r.status === "LATE" && r.minutesLate ? ` · ${r.minutesLate} min late` : ""}
                    {r.note ? ` · ${r.note}` : ""}
                  </p>
                </div>
                <Badge tone={statusTone(r.status)}>{label[r.status]}</Badge>
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
      <RelatedTools area="attendance" />
    </PortalShell>
  );
}
