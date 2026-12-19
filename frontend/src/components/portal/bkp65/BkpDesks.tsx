// A65 BKP — Backup schedules desk. Routes are listed in the header of BkpPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  BackupHistoryPanel,
  BackupJobsPanel,
  ProcedureApprovalPanel,
  RecoveryPointPanel,
} from "./BkpPanels";

export function BackupSchedulesDesk() {
  const [tab, setTab] = usePersistedTab("a65-bkp", "jobs");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Backup schedules"
        intro="What is backed up and how often, whether it worked, who approved the recovery steps, and how much recent work could be lost."
      />
      <Tabs
        tabs={[
          { id: "jobs", label: "Backup jobs" },
          { id: "hist", label: "History" },
          { id: "proc", label: "Recovery procedures" },
          { id: "rpo", label: "Recovery points" },
        ]}
        value={tab}
        onChange={setTab}
        label="Backup sections"
      />
      <TabPanel id={tab}>
        {tab === "jobs" && <BackupJobsPanel />}
        {tab === "hist" && <BackupHistoryPanel />}
        {tab === "proc" && <ProcedureApprovalPanel />}
        {tab === "rpo" && <RecoveryPointPanel />}
      </TabPanel>
    </div>
  );
}
