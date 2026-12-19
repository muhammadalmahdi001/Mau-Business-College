// A65 POL — Policy and compliance follow-up desk. Routes are listed in PolPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  PolicyLibraryPanel,
  PublicStatusPanel,
  RequirementsByCategoryPanel,
  RiskFollowUpPanel,
} from "./PolPanels";

export function PolicyComplianceDesk() {
  const [tab, setTab] = usePersistedTab("a65-pol", "pol");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Policies, risks and requirements"
        intro="Keep the policy library current, close out risks, browse requirements by group and see what the public sees."
      />
      <Tabs
        tabs={[
          { id: "pol", label: "Policy library" },
          { id: "risk", label: "Risk follow-up" },
          { id: "req", label: "Requirements by group" },
          { id: "pub", label: "Public page" },
        ]}
        value={tab}
        onChange={setTab}
        label="Policy sections"
      />
      <TabPanel id={tab}>
        {tab === "pol" && <PolicyLibraryPanel canEdit />}
        {tab === "risk" && <RiskFollowUpPanel />}
        {tab === "req" && <RequirementsByCategoryPanel />}
        {tab === "pub" && <PublicStatusPanel />}
      </TabPanel>
    </div>
  );
}
