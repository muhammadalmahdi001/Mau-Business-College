// A62 DEV — the Developer and Operations desk: API checks, test environments, documentation, errors, supply chain and releases.
// Replaces the generated page dev44-more. Real routes: every route under /registry-dev44 (see the headers of the panel files in this folder).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AuthTestsPanel, ContractPanel, PermissionTestsPanel } from "./ApiPanels";
import { DocsPanel, ErrorsPanel, SandboxPanel, TestDataPanel, UsagePanel } from "./EnvPanels";
import { BuildPanel, MigrationsPanel, ReleaseNotesPanel, ReleasesPanel } from "./ReleasePanels";
import {
  DependenciesPanel,
  LicencesPanel,
  QualityPanel,
  SbomPanel,
  SecretsPanel,
  StaticSecurityPanel,
} from "./SupplyPanels";

const TABS = [
  { id: "auth", label: "Sign in checks" },
  { id: "perm", label: "Permission checks" },
  { id: "contract", label: "API contract" },
  { id: "sandbox", label: "Sandboxes" },
  { id: "data", label: "Test data" },
  { id: "docs", label: "Docs and runbooks" },
  { id: "errors", label: "Errors" },
  { id: "usage", label: "Usage" },
  { id: "deps", label: "Dependencies" },
  { id: "sbom", label: "Bill of materials" },
  { id: "licences", label: "Licences" },
  { id: "secrets", label: "Secrets in code" },
  { id: "quality", label: "Code quality" },
  { id: "security", label: "Security review" },
  { id: "build", label: "Build" },
  { id: "releases", label: "Releases" },
  { id: "notes", label: "Release notes" },
  { id: "migrations", label: "Migrations" },
];

export default function DeveloperDesk({ canRollback }: { canRollback: boolean }) {
  const [tab, setTab] = usePersistedTab("a62-dev-desk", "auth");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Developer and operations desk"
        intro="Check the API from outside, make safe test environments, read the error log, review what the system is built from and ship or roll back a release."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Developer sections" />
      <TabPanel id={tab}>
        {tab === "auth" && <AuthTestsPanel />}
        {tab === "perm" && <PermissionTestsPanel />}
        {tab === "contract" && <ContractPanel />}
        {tab === "sandbox" && <SandboxPanel />}
        {tab === "data" && <TestDataPanel />}
        {tab === "docs" && <DocsPanel />}
        {tab === "errors" && <ErrorsPanel />}
        {tab === "usage" && <UsagePanel />}
        {tab === "deps" && <DependenciesPanel />}
        {tab === "sbom" && <SbomPanel />}
        {tab === "licences" && <LicencesPanel />}
        {tab === "secrets" && <SecretsPanel />}
        {tab === "quality" && <QualityPanel />}
        {tab === "security" && <StaticSecurityPanel />}
        {tab === "build" && <BuildPanel />}
        {tab === "releases" && <ReleasesPanel canRollback={canRollback} />}
        {tab === "notes" && <ReleaseNotesPanel />}
        {tab === "migrations" && <MigrationsPanel />}
      </TabPanel>
    </div>
  );
}
