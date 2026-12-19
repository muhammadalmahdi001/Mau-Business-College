// A65 ATT — Attendance desks. Routes are listed in AttPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AddEvidencePanel, DisputeQueuePanel, MyDisputesPanel, ReconcilePanel } from "./AttPanels";

export function AttendanceCasesDesk() {
  const [tab, setTab] = usePersistedTab("a65-att", "queue");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance disputes and evidence"
        intro="Answer learners who say their attendance is wrong, keep the evidence and check the records."
      />
      <Tabs
        tabs={[
          { id: "queue", label: "Disputes" },
          { id: "ev", label: "Evidence" },
          { id: "rec", label: "Reconcile" },
        ]}
        value={tab}
        onChange={setTab}
        label="Attendance sections"
      />
      <TabPanel id={tab}>
        {tab === "queue" && <DisputeQueuePanel />}
        {tab === "ev" && <AddEvidencePanel />}
        {tab === "rec" && <ReconcilePanel />}
      </TabPanel>
    </div>
  );
}
export function MyAttendanceDisputesDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My attendance disputes"
        intro="Tell us when your attendance record is wrong and follow the answer."
      />
      <MyDisputesPanel />
    </div>
  );
}
