// A62 REL — the Release Management desk. Replaces the generated page rel41-more.
// Real routes: every route under /registry-rel41 (see the headers of the panel files in this folder).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  MigrationsPanel,
  SecretsPanel,
  SmokePanel,
  StagingDeployPanel,
  TestDeployPanel,
} from "./EnvPanels";
import { IncidentPanel, MaintenanceWindowsPanel, RolloutsPanel, UpgradesPanel } from "./OpsPanels";
import {
  ApprovalPanel,
  AuditPanel,
  NotesPanel,
  RollbackPlansPanel,
  VersionsPanel,
} from "./VersionPanels";

const TABS = [
  { id: "versions", label: "Releases" },
  { id: "notes", label: "Release notes" },
  { id: "approval", label: "Approval" },
  { id: "test", label: "Test" },
  { id: "staging", label: "Staging" },
  { id: "smoke", label: "Health checks" },
  { id: "migrations", label: "Migrations" },
  { id: "secrets", label: "Secrets" },
  { id: "rollouts", label: "Staged rollouts" },
  { id: "maintenance", label: "Downtime" },
  { id: "plans", label: "Rollback plans" },
  { id: "incident", label: "Incident rollback" },
  { id: "upgrades", label: "Package upgrades" },
  { id: "audit", label: "Audit" },
];

export default function ReleaseDesk() {
  const [tab, setTab] = usePersistedTab("a62-release-desk", "versions");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Release management"
        intro="Take a change from idea to live: version it, write its notes, get it approved, try it on test and staging, roll it out in steps and know how to undo it."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Release sections" />
      <TabPanel id={tab}>
        {tab === "versions" && <VersionsPanel />}
        {tab === "notes" && <NotesPanel />}
        {tab === "approval" && <ApprovalPanel />}
        {tab === "test" && <TestDeployPanel />}
        {tab === "staging" && <StagingDeployPanel />}
        {tab === "smoke" && <SmokePanel />}
        {tab === "migrations" && <MigrationsPanel />}
        {tab === "secrets" && <SecretsPanel />}
        {tab === "rollouts" && <RolloutsPanel />}
        {tab === "maintenance" && <MaintenanceWindowsPanel />}
        {tab === "plans" && <RollbackPlansPanel />}
        {tab === "incident" && <IncidentPanel />}
        {tab === "upgrades" && <UpgradesPanel />}
        {tab === "audit" && <AuditPanel />}
      </TabPanel>
    </div>
  );
}
