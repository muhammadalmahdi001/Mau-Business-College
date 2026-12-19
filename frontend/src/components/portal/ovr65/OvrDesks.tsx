// A65 OVR — Institutional oversight desk. Routes are listed in OvrPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AuditSearchPanel,
  CompareGroupsPanel,
  MeetingsPanel,
  RatificationsPanel,
} from "./OvrPanels";

export function InstitutionalOversightDesk() {
  const [tab, setTab] = usePersistedTab("a65-ovr", "audit");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Oversight"
        intro="Audit trail, comparisons between intakes and courses, and board meetings with their decisions."
      />
      <Tabs
        tabs={[
          { id: "audit", label: "Audit trail" },
          { id: "cmp", label: "Compare groups" },
          { id: "meet", label: "Board meetings" },
          { id: "rat", label: "Ratifications" },
        ]}
        value={tab}
        onChange={setTab}
        label="Oversight sections"
      />
      <TabPanel id={tab}>
        {tab === "audit" && <AuditSearchPanel />}
        {tab === "cmp" && <CompareGroupsPanel />}
        {tab === "meet" && <MeetingsPanel />}
        {tab === "rat" && <RatificationsPanel />}
      </TabPanel>
    </div>
  );
}
