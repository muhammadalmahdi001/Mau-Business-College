// A65 INT — Proctoring desks. Routes are listed in the header of IntPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  LearnerProctorPanel,
  ProctorNoticePanel,
  ProctorPolicyPanel,
  ProctorSessionsPanel,
} from "./IntPanels";

export function ProctoringStaffDesk() {
  const [tab, setTab] = usePersistedTab("a65-int", "policy");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Proctored exams"
        intro="Decide what is recorded, publish the privacy notice, see who agreed, and review sessions and results."
      />
      <Tabs
        tabs={[
          { id: "policy", label: "Policy" },
          { id: "notice", label: "Notice and consent" },
          { id: "sessions", label: "Sessions and results" },
        ]}
        value={tab}
        onChange={setTab}
        label="Proctoring sections"
      />
      <TabPanel id={tab}>
        {tab === "policy" && <ProctorPolicyPanel />}
        {tab === "notice" && <ProctorNoticePanel />}
        {tab === "sessions" && <ProctorSessionsPanel />}
      </TabPanel>
    </div>
  );
}
export function ProctoringLearnerDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Proctored exam"
        intro="Read what will be recorded, give or withdraw your consent, and start the exam browser."
      />
      <LearnerProctorPanel />
    </div>
  );
}
