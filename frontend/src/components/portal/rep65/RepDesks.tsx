// A65 REP — desks for regulator returns, learning-activity records and report subscriptions.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ActivityExportPanel,
  ContentActivityPanel,
  MyActivityPanel,
  RegulatorReturnsPanel,
  ReportSubscriptionsPanel,
  SearchInsightsPanel,
} from "./RepPanels";

export function RegulatorReturnsDesk() {
  const [tab, setTab] = usePersistedTab("a65-rep-reg", "returns");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Returns and records"
        intro="Files for TVETA and KNQA, learning records for other systems, and what people search for."
      />
      <Tabs
        tabs={[
          { id: "returns", label: "Regulator returns" },
          { id: "xapi", label: "Learning records" },
          { id: "search", label: "Search insights" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "returns" && <RegulatorReturnsPanel />}
        {tab === "xapi" && <ActivityExportPanel />}
        {tab === "search" && <SearchInsightsPanel />}
      </TabPanel>
    </div>
  );
}
export function ReportsAndActivityDesk() {
  const [tab, setTab] = usePersistedTab("a65-rep-trn", "subs");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports and activity"
        intro="Reports sent to you on a schedule, and what learners have done in your courses."
      />
      <Tabs
        tabs={[
          { id: "subs", label: "My subscriptions" },
          { id: "act", label: "Course activity" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "subs" && <ReportSubscriptionsPanel />}
        {tab === "act" && <ContentActivityPanel />}
      </TabPanel>
    </div>
  );
}
export function MyLearningRecordDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My learning record"
        intro="What the learning tools have recorded about your activity."
      />
      <MyActivityPanel />
    </div>
  );
}
export function SubscriptionsOnlyDesk() {
  return (
    <div className="space-y-4">
      <PageHeader title="Scheduled reports" intro="Choose which reports reach you and how often." />
      <ReportSubscriptionsPanel />
    </div>
  );
}
