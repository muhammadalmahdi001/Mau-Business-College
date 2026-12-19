// A65 ACL — Access Operations desk. Routes are listed in the header of AclPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ChangeApprovalsPanel,
  DelegationsPanel,
  DenialsPanel,
  EmergencyPanel,
  ExpiringPanel,
  ExplainPanel,
  InheritancePanel,
} from "./AclPanels";

export function AccessOpsDesk() {
  const [tab, setTab] = usePersistedTab("a65-acl", "expiring");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Access operations"
        intro="Renew ending grants, approve changes, block or lend access, and handle emergencies."
      />
      <Tabs
        tabs={[
          { id: "expiring", label: "Ending soon" },
          { id: "changes", label: "Change approvals" },
          { id: "deleg", label: "Lending" },
          { id: "deny", label: "Blocks" },
          { id: "inherit", label: "Passing down" },
          { id: "emerg", label: "Emergency" },
          { id: "why", label: "Why or why not" },
        ]}
        value={tab}
        onChange={setTab}
        label="Access sections"
      />
      <TabPanel id={tab}>
        {tab === "expiring" && <ExpiringPanel />}
        {tab === "changes" && <ChangeApprovalsPanel />}
        {tab === "deleg" && <DelegationsPanel />}
        {tab === "deny" && <DenialsPanel />}
        {tab === "inherit" && <InheritancePanel />}
        {tab === "emerg" && <EmergencyPanel />}
        {tab === "why" && <ExplainPanel />}
      </TabPanel>
    </div>
  );
}
