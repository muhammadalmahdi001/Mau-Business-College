// A64 GRD — Grading, Gradebook and Results desks. Replaces the generated pages grade-ops and grade-ops-more.
// Real routes: every route of /grade-ops listed in the headers of ScoreChangePanels and FairnessPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AskConsiderationPanel,
  ConsiderationsPanel,
  IntegrityLinksPanel,
  LocksPanel,
  MissingWorkPanel,
  ReopeningsPanel,
  ResitsPanel,
} from "./FairnessPanels";
import { BorderlinePanel, ImportPanel, OverridesPanel, ReconcilePanel } from "./ScoreChangePanels";

const OFFICE_TABS = [
  { id: "reconcile", label: "Check the marks" },
  { id: "import", label: "Import marks" },
  { id: "borderline", label: "Close to a pass" },
  { id: "overrides", label: "Changing a mark" },
  { id: "missing", label: "Missing work" },
  { id: "resits", label: "Resits" },
  { id: "consider", label: "Special consideration" },
  { id: "integrity", label: "Integrity cases" },
  { id: "locks", label: "Lock grades" },
  { id: "reopen", label: "Reopen grades" },
];

export function GradingOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a64-grd-office", "reconcile");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Grades and results"
        intro="Check, import and protect marks: find mistakes, change a mark with two sets of eyes, handle missing work and special consideration, and lock results once they are final."
      />
      <Tabs tabs={OFFICE_TABS} value={tab} onChange={setTab} label="Grades sections" />
      <TabPanel id={tab}>
        {tab === "reconcile" && <ReconcilePanel />}
        {tab === "import" && <ImportPanel />}
        {tab === "borderline" && <BorderlinePanel />}
        {tab === "overrides" && <OverridesPanel />}
        {tab === "missing" && <MissingWorkPanel />}
        {tab === "resits" && <ResitsPanel />}
        {tab === "consider" && <ConsiderationsPanel />}
        {tab === "integrity" && <IntegrityLinksPanel />}
        {tab === "locks" && <LocksPanel />}
        {tab === "reopen" && <ReopeningsPanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "reconcile", label: "Check my marks" },
  { id: "import", label: "Import marks" },
  { id: "borderline", label: "Close to a pass" },
  { id: "missing", label: "Missing work" },
  { id: "resits", label: "Resits" },
  { id: "consider", label: "Special consideration" },
];

export function GradingTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a64-grd-trainer", "reconcile");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Marks and results"
        intro="Check that your marks add up, bring marks in from a spreadsheet, and record how missing work and resits are treated."
      />
      <Tabs tabs={TRAINER_TABS} value={tab} onChange={setTab} label="Marks sections" />
      <TabPanel id={tab}>
        {tab === "reconcile" && <ReconcilePanel />}
        {tab === "import" && <ImportPanel />}
        {tab === "borderline" && <BorderlinePanel />}
        {tab === "missing" && <MissingWorkPanel />}
        {tab === "resits" && <ResitsPanel />}
        {tab === "consider" && <ConsiderationsPanel />}
      </TabPanel>
    </div>
  );
}

export function GradingLearnerDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Special consideration"
        intro="If something outside your control hurt your result, ask for it to be taken into account."
      />
      <AskConsiderationPanel />
    </div>
  );
}
