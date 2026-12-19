// A62 ADM — the LMS Administration desk. Replaces the generated page "administration" (registry-adm39).
// Real routes: every route under /registry-adm39 (see the headers of StructurePanels, PolicyPanels, OperationsPanels and CompliancePanels).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { A11yCompliancePanel, ConfigExportPanel, DelegationPanel } from "./CompliancePanels";
import {
  BackupPanel,
  FailedJobsPanel,
  FlagsPanel,
  MaintenancePanel,
  ScheduledTasksPanel,
} from "./OperationsPanels";
import {
  AiBudgetPanel,
  ConfigChangesPanel,
  GradingPanel,
  PrivacyPolicyPanel,
} from "./PolicyPanels";
import { CategoriesPanel, CourseArchivePanel } from "./StructurePanels";

const TABS = [
  { id: "categories", label: "Categories" },
  { id: "archive", label: "Course archive" },
  { id: "grading", label: "Grading rules" },
  { id: "ai", label: "AI budgets" },
  { id: "privacy", label: "Privacy policy" },
  { id: "changes", label: "Setting changes" },
  { id: "backups", label: "Backups" },
  { id: "jobs", label: "Failed jobs" },
  { id: "tasks", label: "Scheduled tasks" },
  { id: "maintenance", label: "Maintenance" },
  { id: "flags", label: "Feature flags" },
  { id: "access", label: "Accessibility" },
  { id: "delegate", label: "Delegation" },
  { id: "export", label: "Export settings" },
];

export default function AdministrationDesk() {
  const [tab, setTab] = usePersistedTab("a62-admin-desk", "categories");
  return (
    <div className="space-y-4">
      <PageHeader
        title="LMS administration"
        intro="The settings and checks that keep the college's learning system organised, fair and running: categories, grading rules, AI limits, the privacy policy, backups, jobs, maintenance, feature rollouts and accessibility."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Administration sections" />
      <TabPanel id={tab}>
        {tab === "categories" && <CategoriesPanel />}
        {tab === "archive" && <CourseArchivePanel />}
        {tab === "grading" && <GradingPanel />}
        {tab === "ai" && <AiBudgetPanel />}
        {tab === "privacy" && <PrivacyPolicyPanel />}
        {tab === "changes" && <ConfigChangesPanel />}
        {tab === "backups" && <BackupPanel />}
        {tab === "jobs" && <FailedJobsPanel />}
        {tab === "tasks" && <ScheduledTasksPanel />}
        {tab === "maintenance" && <MaintenancePanel />}
        {tab === "flags" && <FlagsPanel />}
        {tab === "access" && <A11yCompliancePanel />}
        {tab === "delegate" && <DelegationPanel />}
        {tab === "export" && <ConfigExportPanel />}
      </TabPanel>
    </div>
  );
}
