// A65 STU — Student Learning Experience desk. Routes are listed in the headers of StuWork and StuLearn.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { CalendarRemindersPanel, GoalsPanel, PickUpPanel, PlanPanel } from "./StuWork";
import { OfficeHoursPanel } from "../trn65/TrnPractice";
import {
  CertificatesPanel,
  FeedbackTrainersPanel,
  GroupsPanel,
  PreferencesPanel,
  ReflectionsPanel,
  SelfAssessmentPanel,
} from "./StuLearn";

export function StudentHubDesk() {
  const [tab, setTab] = useTab();
  return (
    <div className="space-y-4">
      <PageHeader
        title="My learning"
        intro="Pick up where you stopped, set goals, plan your time, act on feedback and keep your certificates."
      />
      <Tabs
        tabs={[
          { id: "now", label: "Where I am" },
          { id: "goals", label: "Goals" },
          { id: "plan", label: "Study plan" },
          { id: "cal", label: "Calendar and reminders" },
          { id: "fb", label: "Feedback and trainers" },
          { id: "groups", label: "Study groups" },
          { id: "refl", label: "Reflections" },
          { id: "self", label: "Self-assessment" },
          { id: "prefs", label: "Preferences" },
          { id: "hours", label: "Office hours" },
          { id: "certs", label: "Certificates" },
        ]}
        value={tab}
        onChange={setTab}
        label="Learning sections"
      />
      <TabPanel id={tab}>
        {tab === "now" && <PickUpPanel />}
        {tab === "goals" && <GoalsPanel />}
        {tab === "plan" && <PlanPanel />}
        {tab === "cal" && <CalendarRemindersPanel />}
        {tab === "fb" && <FeedbackTrainersPanel />}
        {tab === "groups" && <GroupsPanel />}
        {tab === "refl" && <ReflectionsPanel />}
        {tab === "self" && <SelfAssessmentPanel />}
        {tab === "prefs" && <PreferencesPanel />}
        {tab === "hours" && <OfficeHoursPanel learner />}
        {tab === "certs" && <CertificatesPanel />}
      </TabPanel>
    </div>
  );
}
const useTab = () => usePersistedTab("a65-stu", "now");
