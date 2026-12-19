// A34 — one learner page for the new tools: today (resume, goals, plan, reminders, calendars), learning (feedback, groups, reflection, preferences, certificates) and consultations.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import OpsConsole from "../../components/portal/OpsConsole";
import { useCurrentUserName } from "../../lib/api";
import { calendarOps } from "../../lib/ops-configs/cal";
import { feedbackLearnerOps } from "../../lib/ops-configs/fdb"; // A35
import { communicationsLearnerOps } from "../../lib/ops-configs/com"; // A35
import { myDataOps } from "../../lib/ops-configs/dex"; // A35 DATA030
import { myFilesOps } from "../../lib/ops-configs/fil"; // A36 FIL
import { iamSelfOps } from "../../lib/ops-configs/iam"; // A36 IAM
import { libraryLearnerOps } from "../../lib/ops-configs/lib"; // A36 LIB
import {
  studentConsult,
  studentGroups,
  studentLearning,
  studentToday,
} from "../../lib/ops-configs/stu";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/exams", label: "Assessment Centre" },
  { to: "/student/hub", label: "Study hub" },
];
const tabs = {
  "Today and planning": studentToday,
  "Learning tools": studentLearning,
  Calendar: calendarOps,
  Groups: studentGroups,
  Consultations: studentConsult,
  Feedback: feedbackLearnerOps,
  "Messages and consent": communicationsLearnerOps,
  "My data": myDataOps,
  "My files": myFilesOps,
  "My reading": libraryLearnerOps,
  "My security": iamSelfOps,
};
export default function StudentHub() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState<keyof typeof tabs>("Today and planning");
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Study hub</h1>
      <div className="mt-2 flex flex-wrap gap-2 text-sm" role="tablist">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={`border px-3 py-1 ${tab === k ? "border-ink bg-ink text-paper" : "border-line"}`}
            onClick={() => setTab(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <OpsConsole key={tab} config={tabs[tab]} />
    </PortalShell>
  );
}
