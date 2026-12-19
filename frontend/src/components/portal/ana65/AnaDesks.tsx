// A65 ANA — Analytics Trust and Early Intervention Desk: replaces the generated ana pages. Routes are listed in the header of AnaPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  DataQualityPanel,
  FairnessPanel,
  MetricDocsPanel,
  PathsAndProgressionPanel,
  PredictionPanel,
  RetentionPanel,
} from "./AnaPanels";

const ADMIN = [
  { id: "quality", label: "Can we trust the data?" },
  { id: "docs", label: "How figures are worked out" },
  { id: "paths", label: "Paths and progression" },
  { id: "predict", label: "Completion prediction" },
  { id: "fair", label: "Fairness review" },
  { id: "keep", label: "How long usage data is kept" },
];
export function AnalyticsAdminDesk() {
  const [tab, setTab] = usePersistedTab("a65-ana-admin", "quality");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Learning analytics and early intervention"
        intro="Check the data behind the numbers, read how each figure is worked out, and use the completion model with care."
      />
      <Tabs tabs={ADMIN} value={tab} onChange={setTab} label="Analytics sections" />
      <TabPanel id={tab}>
        {tab === "quality" && <DataQualityPanel canRun />}
        {tab === "docs" && <MetricDocsPanel />}
        {tab === "paths" && <PathsAndProgressionPanel />}
        {tab === "predict" && <PredictionPanel canTrain />}
        {tab === "fair" && <FairnessPanel canDecide />}
        {tab === "keep" && <RetentionPanel canChange />}
      </TabPanel>
    </div>
  );
}
const TRAINER = [
  { id: "docs", label: "How figures are worked out" },
  { id: "paths", label: "Paths and progression" },
  { id: "predict", label: "Who may need support" },
  { id: "quality", label: "Can we trust the data?" },
];
export function AnalyticsTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-ana-trainer", "paths");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Learning analytics"
        intro="See how your learners are progressing, and who may need a conversation."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="Analytics sections" />
      <TabPanel id={tab}>
        {tab === "docs" && <MetricDocsPanel />}
        {tab === "paths" && <PathsAndProgressionPanel />}
        {tab === "predict" && <PredictionPanel canTrain={false} />}
        {tab === "quality" && <DataQualityPanel canRun={false} />}
      </TabPanel>
    </div>
  );
}
