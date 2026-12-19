// A64 VBL — Virtual Business Lab desks. Replaces the generated pages integration-vbl and integration-vbl-more.
// Real routes: every route of /integration/v1 listed in the headers of the panel files in this folder (two are called by the Lab's own servers and have no screen: /sso/assertion and /webhooks/vbl).
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ActivityPanel,
  ApprovalsPanel,
  CataloguePanel,
  LabTaskPanel,
  MyLabProgress,
  MyLabTasks,
  UnitReportPanel,
} from "./ResultsPanels";
import {
  ConnectionPanel,
  MarksMappingPanel,
  OutcomeMappingPanel,
  RubricMappingPanel,
  UnitLinksPanel,
} from "./SetupPanels";
import { KeysPanel, LedgerPanel, QueuePanel, ResyncPanel } from "./SyncPanels";

const ADMIN_TABS = [
  { id: "connection", label: "Connection" },
  { id: "units", label: "Linked units" },
  { id: "marks", label: "Marks" },
  { id: "outcomes", label: "Outcomes" },
  { id: "rubrics", label: "Rubrics" },
  { id: "results", label: "Results" },
  { id: "activity", label: "Activity" },
  { id: "report", label: "Class report" },
  { id: "task", label: "Lab task" },
  { id: "queue", label: "Send queue" },
  { id: "ledger", label: "Message log" },
  { id: "resync", label: "Send again" },
  { id: "keys", label: "Keys" },
  { id: "catalogue", label: "Activity types" },
];

export function LabAdminDesk() {
  const [tab, setTab] = usePersistedTab("a64-vbl-admin", "connection");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Virtual Business Lab"
        intro="Connect the portal to the Lab, map its results onto units, marks and outcomes, approve what learners produce and keep the two systems in step."
      />
      <Tabs tabs={ADMIN_TABS} value={tab} onChange={setTab} label="Virtual Business Lab sections" />
      <TabPanel id={tab}>
        {tab === "connection" && <ConnectionPanel />}
        {tab === "units" && <UnitLinksPanel />}
        {tab === "marks" && <MarksMappingPanel />}
        {tab === "outcomes" && <OutcomeMappingPanel />}
        {tab === "rubrics" && <RubricMappingPanel />}
        {tab === "results" && <ApprovalsPanel canReverse />}
        {tab === "activity" && <ActivityPanel />}
        {tab === "report" && <UnitReportPanel />}
        {tab === "task" && <LabTaskPanel />}
        {tab === "queue" && <QueuePanel />}
        {tab === "ledger" && <LedgerPanel />}
        {tab === "resync" && <ResyncPanel />}
        {tab === "keys" && <KeysPanel />}
        {tab === "catalogue" && <CataloguePanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "results", label: "Results to approve" },
  { id: "activity", label: "Activity" },
  { id: "report", label: "Class report" },
  { id: "task", label: "Lab task" },
  { id: "catalogue", label: "Activity types" },
];

export function LabTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a64-vbl-trainer", "results");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Virtual Business Lab"
        intro="Approve the results your learners earn in the Lab, follow what they are doing and choose the Lab task for each unit."
      />
      <Tabs tabs={TRAINER_TABS} value={tab} onChange={setTab} label="Lab sections" />
      <TabPanel id={tab}>
        {tab === "results" && <ApprovalsPanel canReverse={false} />}
        {tab === "activity" && <ActivityPanel />}
        {tab === "report" && <UnitReportPanel />}
        {tab === "task" && <LabTaskPanel />}
        {tab === "catalogue" && <CataloguePanel />}
      </TabPanel>
    </div>
  );
}

const LEARNER_TABS = [
  { id: "progress", label: "My progress" },
  { id: "tasks", label: "My Lab tasks" },
];

export function LabLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-vbl-learner", "progress");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My Virtual Business Lab"
        intro="Your tasks in the Lab, what you have finished and the results your trainer has approved."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="My Lab sections" />
      <TabPanel id={tab}>
        {tab === "progress" && <MyLabProgress />}
        {tab === "tasks" && <MyLabTasks />}
      </TabPanel>
    </div>
  );
}
