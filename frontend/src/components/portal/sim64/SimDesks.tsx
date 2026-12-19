// A64 SIM — Simulation Labs desks. Replaces the generated pages sim37 and sim37-more.
// Real routes: every route of /registry-sim37 listed in the header of SimPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  EvidencePackPanel,
  LabAccessPanel,
  LabConnectionsPanel,
  LabDeadlinesPanel,
  LabReturn,
  MyAccessPanel,
  MyLabsPanel,
  ProblemQueuePanel,
  ReportProblemPanel,
} from "./SimPanels";

const LEARNER_TABS = [
  { id: "labs", label: "My labs" },
  { id: "problem", label: "Report a problem" },
  { id: "access", label: "Who looked at my work" },
];

export function SimLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-sim-learner", "labs");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Simulation labs"
        intro="Practise in a safe copy of the real thing. Open a lab from here, work in it, and come back so your visit is recorded."
      />
      <LabReturn />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Lab sections" />
      <TabPanel id={tab}>
        {tab === "labs" && <MyLabsPanel />}
        {tab === "problem" && <ReportProblemPanel />}
        {tab === "access" && <MyAccessPanel />}
      </TabPanel>
    </div>
  );
}

const STAFF_TABS = [
  { id: "deadlines", label: "Deadlines" },
  { id: "problems", label: "Learner problems" },
  { id: "evidence", label: "Evidence export" },
  { id: "access", label: "Access history" },
];

export function SimStaffDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab(admin ? "a64-sim-admin" : "a64-sim-trainer", "deadlines");
  const tabs = admin ? [...STAFF_TABS, { id: "labs", label: "Lab connections" }] : STAFF_TABS;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Simulation labs"
        intro="Set lab deadlines, answer learners’ problems, export evidence of lab work with a fingerprint and see who accessed it."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Lab sections" />
      <TabPanel id={tab}>
        {tab === "deadlines" && <LabDeadlinesPanel />}
        {tab === "problems" && <ProblemQueuePanel />}
        {tab === "evidence" && <EvidencePackPanel />}
        {tab === "access" && <LabAccessPanel />}
        {tab === "labs" && <LabConnectionsPanel />}
      </TabPanel>
    </div>
  );
}

export const SimAdminDesk = () => <SimStaffDesk admin />;
export const SimTrainerDesk = () => <SimStaffDesk admin={false} />;
