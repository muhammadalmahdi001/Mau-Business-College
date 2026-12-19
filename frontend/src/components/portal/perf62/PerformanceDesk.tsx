// A62 PERF — the Performance and Scalability desk. Replaces the generated page perf40-more.
// Real routes: every route under /registry-perf40 (see LoadPanels.tsx, InfraPanels.tsx and perfRoutes.ts).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  BalancerPanel,
  CdnPanel,
  GatePanel,
  QueuePanel,
  RecoveryPanel,
  ScalingPanel,
  SessionsPanel,
} from "./InfraPanels";
import { LoadPanel } from "./LoadPanels";

const TABS = [
  { id: "gate", label: "Release gate" },
  { id: "load", label: "Normal load" },
  { id: "stress", label: "Stress" },
  { id: "endurance", label: "Endurance" },
  { id: "exam", label: "Exam peak" },
  { id: "live", label: "Live class peak" },
  { id: "scaling", label: "Scaling" },
  { id: "balancer", label: "Load balancer" },
  { id: "cdn", label: "CDN" },
  { id: "sessions", label: "Sessions" },
  { id: "queue", label: "Job queue" },
  { id: "recovery", label: "Recovery" },
];

export default function PerformanceDesk() {
  const [tab, setTab] = usePersistedTab("a62-perf-desk", "gate");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Performance and scalability"
        intro="Plan and record load tests, see whether the system is ready to release, and check that it can grow across several servers."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Performance sections" />
      <TabPanel id={tab}>
        {tab === "gate" && <GatePanel />}
        {tab === "load" && <LoadPanel kind="load" />}
        {tab === "stress" && <LoadPanel kind="stress" />}
        {tab === "endurance" && <LoadPanel kind="endurance" />}
        {tab === "exam" && <LoadPanel kind="exam" />}
        {tab === "live" && <LoadPanel kind="live" />}
        {tab === "scaling" && <ScalingPanel />}
        {tab === "balancer" && <BalancerPanel />}
        {tab === "cdn" && <CdnPanel />}
        {tab === "sessions" && <SessionsPanel />}
        {tab === "queue" && <QueuePanel />}
        {tab === "recovery" && <RecoveryPanel />}
      </TabPanel>
    </div>
  );
}
