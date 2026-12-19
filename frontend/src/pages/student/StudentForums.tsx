import PortalShell from "../../components/portal/PortalShell";
import RelatedTools from "../../components/portal/RelatedTools";
import CourseForum from "../../components/CourseForum";
import { useEffect, useState } from "react";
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

export default function StudentForums() {
  const userName = useCurrentUserName();
  // A10 — students pick one of their own courses; before, they had to type a course ID they have no way to know
  const [courses, setCourses] = useState<{ courseId: string; title: string }[] | null>(null);
  const [courseId, setCourseId] = useState("");
  useEffect(() => {
    apiFetch<{ courseId: string; title: string }[]>("/me/courses")
      .then((c) => {
        setCourses(c);
        if (c[0]) setCourseId(c[0].courseId);
      })
      .catch(() => setCourses([]));
  }, []);
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Discussion forums</h1>
      {courses && courses.length === 0 && (
        <p className="mt-4 text-sm text-ink/60">
          You are not enrolled in a course with a forum yet.
        </p>
      )}
      {courses && courses.length > 0 && (
        <label className="mt-4 block max-w-sm">
          <span className="text-sm font-medium text-ink/80">Course</span>
          <select
            className="input mt-1.5"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
          >
            {courses.map((c) => (
              <option key={c.courseId} value={c.courseId}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mt-8">
        {courseId && <CourseForum key={courseId} defaultCourseId={courseId} hideCourseInput />}
      </div>
      <RelatedTools area="forums" />
    </PortalShell>
  );
}
