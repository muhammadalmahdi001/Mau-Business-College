// A65 CAL — Calendar Desk: replaces the generated cal40 pages. Routes are listed in the header of CalPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  CourseRevisionPanel,
  DeadlineAndSourcePanel,
  StudyPlannerPanel,
  SyncMonitorPanel,
} from "./CalPanels";

export function StudyCalendarLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a65-cal-student", "plan");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Study planner"
        intro="Plan study sessions, set reminders, spot deadline pile-ups and see where each calendar entry comes from."
      />
      <Tabs
        tabs={[
          { id: "plan", label: "My study plan" },
          { id: "clash", label: "Deadlines and sources" },
        ]}
        value={tab}
        onChange={setTab}
        label="Planner sections"
      />
      <TabPanel id={tab}>
        {tab === "plan" && <StudyPlannerPanel />}
        {tab === "clash" && <DeadlineAndSourcePanel />}
      </TabPanel>
    </div>
  );
}
export function CalendarStaffDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab(admin ? "a65-cal-admin" : "a65-cal-trainer", "revision");
  const tabs = [
    { id: "revision", label: "Revision sessions" },
    ...(admin ? [{ id: "sync", label: "Calendar sync" }] : []),
    { id: "mine", label: "My own calendar" },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Calendar and deadlines"
        intro="Schedule revision for whole courses, watch calendar sync, and manage your own study time."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Calendar sections" />
      <TabPanel id={tab}>
        {tab === "revision" && <CourseRevisionPanel />}
        {tab === "sync" && <SyncMonitorPanel canManage />}
        {tab === "mine" && <StudyPlannerPanel />}
      </TabPanel>
    </div>
  );
}
export const CalendarAdminDesk = () => <CalendarStaffDesk admin />;
export const CalendarTrainerDesk = () => <CalendarStaffDesk admin={false} />;
