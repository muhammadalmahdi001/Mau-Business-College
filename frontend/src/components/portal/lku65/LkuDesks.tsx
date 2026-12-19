// A65 LKU — staff look-up desks: a learner's analytics, a person's account record, record trails, result approvals and role changes.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ApprovalStatusPanel,
  LearnerInsightPanel,
  PersonActivityPanel,
  RecordTrailPanel,
  RolePermissionsPanel,
} from "./LkuPanels";

export function PeopleLookupDesk() {
  const [tab, setTab] = usePersistedTab("a65-lku-adm", "person");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Look-ups"
        intro="A person's account record, a learner's analytics, role changes, and the history of a course or programme."
      />
      <Tabs
        tabs={[
          { id: "person", label: "Account record" },
          { id: "learner", label: "Learner analytics" },
          { id: "trail", label: "Course and programme history" },
          { id: "roles", label: "Role changes" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "person" && <PersonActivityPanel />}
        {tab === "learner" && <LearnerInsightPanel />}
        {tab === "trail" && <RecordTrailPanel />}
        {tab === "roles" && <RolePermissionsPanel />}
      </TabPanel>
    </div>
  );
}
export function LearnerInsightTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-lku-trn", "learner");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Learner insight"
        intro="How one learner is doing, and where each of your result sets has reached in approval."
      />
      <Tabs
        tabs={[
          { id: "learner", label: "Learner analytics" },
          { id: "appr", label: "Result approval" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "learner" && <LearnerInsightPanel />}
        {tab === "appr" && <ApprovalStatusPanel />}
      </TabPanel>
    </div>
  );
}
export function ResultApprovalWatchDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Result approval status"
        intro="Follow a result set through each approval step."
      />
      <ApprovalStatusPanel />
    </div>
  );
}
