// A65 SRE — Security resilience desk. Routes are listed in the header of SrePanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AuditSealPanel,
  DrExercisesPanel,
  RestoreTestsPanel,
  VulnerabilityPanel,
} from "./SrePanels";

export function SecurityResilienceDesk() {
  const [tab, setTab] = usePersistedTab("a65-sre", "seal");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Security resilience"
        intro="Prove the audit log is untouched, practise restoring from backups and recovering from disaster, and track known weaknesses."
      />
      <Tabs
        tabs={[
          { id: "seal", label: "Audit seal" },
          { id: "restore", label: "Restore tests" },
          { id: "dr", label: "Recovery exercises" },
          { id: "vuln", label: "Vulnerabilities" },
        ]}
        value={tab}
        onChange={setTab}
        label="Resilience sections"
      />
      <TabPanel id={tab}>
        {tab === "seal" && <AuditSealPanel />}
        {tab === "restore" && <RestoreTestsPanel />}
        {tab === "dr" && <DrExercisesPanel />}
        {tab === "vuln" && <VulnerabilityPanel />}
      </TabPanel>
    </div>
  );
}
