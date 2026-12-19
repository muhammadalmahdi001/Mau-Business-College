// A65 UX — Usability Desk: replaces the generated ux40 pages. Routes are listed in the header of UxPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  DisplayRulesPanel,
  InterfaceAuditPanel,
  MyReportsPanel,
  SearchBarTester,
  TriagePanel,
  UsabilityStudiesPanel,
} from "./UxPanels";

const ADMIN = [
  { id: "triage", label: "Reports from users" },
  { id: "audit", label: "Interface checks" },
  { id: "search", label: "Search bar" },
  { id: "display", label: "Dates and drafts" },
  { id: "studies", label: "Usability sessions" },
];
export function UsabilityAdminDesk() {
  const [tab, setTab] = usePersistedTab("a65-ux-admin", "triage");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Usability and user experience"
        intro="Handle reports about the portal, check that it is consistent, and run usability sessions with real users."
      />
      <Tabs tabs={ADMIN} value={tab} onChange={setTab} label="Usability sections" />
      <TabPanel id={tab}>
        {tab === "triage" && <TriagePanel />}
        {tab === "audit" && <InterfaceAuditPanel />}
        {tab === "search" && <SearchBarTester />}
        {tab === "display" && <DisplayRulesPanel />}
        {tab === "studies" && <UsabilityStudiesPanel />}
      </TabPanel>
    </div>
  );
}
export function UsabilityMemberDesk() {
  const [tab, setTab] = usePersistedTab("a65-ux-member", "mine");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My reports and display settings"
        intro="See the answers to problems you reported, and check how dates and saved drafts work for you."
      />
      <Tabs
        tabs={[
          { id: "mine", label: "My reports" },
          { id: "display", label: "Dates and drafts" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "mine" && <MyReportsPanel />}
        {tab === "display" && <DisplayRulesPanel />}
      </TabPanel>
    </div>
  );
}
