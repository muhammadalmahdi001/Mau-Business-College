// A63 PERF — the Performance, Scalability and Reliability desk. Replaces the generated page performance-ops.
// Real routes: every route under /registry-perf39 (see the headers of the panel files in this folder).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { MonitorPanel } from "./Alerts";
import { CachePanel, InvalidationPanel, LimitsPanel } from "./Cache";
import { CapacityPanel, DatabasePanel, OverviewPanel } from "./Health";
import { ResiliencePanel, SloPanel, UptimePanel } from "./Resilience";
import { TestRunsPanel } from "./Tests";
import { UploadPanel } from "./Uploads";

const TABS = [
  { id: "overview", label: "At a glance" },
  { id: "latency", label: "Slow pages" },
  { id: "errors", label: "Failing requests" },
  { id: "backlog", label: "Waiting jobs" },
  { id: "resources", label: "Server strain" },
  { id: "uptime", label: "Uptime" },
  { id: "resilience", label: "Degraded mode and breakers" },
  { id: "slo", label: "Promises" },
  { id: "database", label: "Database" },
  { id: "capacity", label: "Capacity" },
  { id: "cache", label: "Remembering" },
  { id: "forget", label: "Forgetting" },
  { id: "limits", label: "Allowances" },
  { id: "uploads", label: "Big uploads" },
  { id: "tests", label: "Load tests" },
];

export default function ReliabilityDesk() {
  const [tab, setTab] = usePersistedTab("a63-reliability-desk", "overview");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Speed, capacity and staying up"
        intro="See how the system is doing, set the alarms that warn you early, choose how it behaves when it is overloaded and plan for growth."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reliability sections" />
      <TabPanel id={tab}>
        {tab === "overview" && <OverviewPanel go={setTab} />}
        {tab === "latency" && <MonitorPanel kind="latency" />}
        {tab === "errors" && <MonitorPanel kind="errors" />}
        {tab === "backlog" && <MonitorPanel kind="backlog" />}
        {tab === "resources" && <MonitorPanel kind="resources" />}
        {tab === "uptime" && <UptimePanel />}
        {tab === "resilience" && <ResiliencePanel />}
        {tab === "slo" && <SloPanel />}
        {tab === "database" && <DatabasePanel />}
        {tab === "capacity" && <CapacityPanel />}
        {tab === "cache" && <CachePanel />}
        {tab === "forget" && <InvalidationPanel />}
        {tab === "limits" && <LimitsPanel />}
        {tab === "uploads" && <UploadPanel />}
        {tab === "tests" && <TestRunsPanel />}
      </TabPanel>
    </div>
  );
}
