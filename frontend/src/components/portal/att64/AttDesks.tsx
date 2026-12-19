// A64 ATT — Attendance and Participation desks. Replaces the generated pages attendance-ops and attendance-ops-more.
// Real routes: every route of /attendance-ops listed in the headers of RecordPanels and ClassPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ParticipationPanel,
  SessionsPanel,
  WarningsPanel,
  MyParticipationPanel,
} from "./ClassPanels";
import {
  CorrectionsPanel,
  ExcusesPanel,
  HistoryPanel,
  MyExcusesPanel,
  PolicyPanel,
  RegisterImportPanel,
} from "./RecordPanels";

const TEACH_TABS = [
  { id: "history", label: "Attendance history" },
  { id: "import", label: "Import a register" },
  { id: "excuses", label: "Excused absences" },
  { id: "corrections", label: "Corrections" },
  { id: "warnings", label: "Warnings" },
  { id: "sessions", label: "Sessions" },
  { id: "participation", label: "Participation" },
  { id: "policy", label: "Rules" },
];

export function AttendanceStaffDesk({ office }: { office: boolean }) {
  const [tab, setTab] = usePersistedTab(office ? "a64-att-office" : "a64-att-trainer", "history");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance and participation"
        intro="Keep registers accurate and fair: import them, excuse absences, correct mistakes, warn learners early and recognise good participation."
      />
      <Tabs tabs={TEACH_TABS} value={tab} onChange={setTab} label="Attendance sections" />
      <TabPanel id={tab}>
        {tab === "history" && <HistoryPanel canSeeLog={office} />}
        {tab === "import" && <RegisterImportPanel />}
        {tab === "excuses" && <ExcusesPanel />}
        {tab === "corrections" && <CorrectionsPanel />}
        {tab === "warnings" && <WarningsPanel />}
        {tab === "sessions" && <SessionsPanel />}
        {tab === "participation" && <ParticipationPanel />}
        {tab === "policy" && <PolicyPanel canEdit={office} />}
      </TabPanel>
    </div>
  );
}

export const AttendanceOfficeDesk = () => <AttendanceStaffDesk office />;
export const AttendanceTrainerDesk = () => <AttendanceStaffDesk office={false} />;

const LEARNER_TABS = [
  { id: "excuses", label: "Excuses and corrections" },
  { id: "participation", label: "My participation" },
  { id: "rules", label: "Attendance rules" },
];

export function AttendanceLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-att-learner", "excuses");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My attendance"
        intro="Tell your trainers why you missed a class, ask for a wrong record to be fixed, and see your participation points."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="My attendance sections" />
      <TabPanel id={tab}>
        {tab === "excuses" && <MyExcusesPanel />}
        {tab === "participation" && <MyParticipationPanel />}
        {tab === "rules" && <PolicyPanel canEdit={false} />}
      </TabPanel>
    </div>
  );
}
