// A65 SCA — Security scans and privacy desk. Routes are listed in ScaPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { PiaPanel, ScansPanel, TransfersPanel } from "./ScaPanels";

export function SecurityScansPrivacyDesk() {
  const [tab, setTab] = usePersistedTab("a65-sca", "scans");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Scans, privacy assessments and transfers"
        intro="Load security scan reports, assess privacy risk, and review data sent abroad."
      />
      <Tabs
        tabs={[
          { id: "scans", label: "Security scans" },
          { id: "pia", label: "Privacy impact" },
          { id: "tr", label: "Data sent abroad" },
        ]}
        value={tab}
        onChange={setTab}
        label="Scan sections"
      />
      <TabPanel id={tab}>
        {tab === "scans" && <ScansPanel />}
        {tab === "pia" && <PiaPanel canDecide />}
        {tab === "tr" && <TransfersPanel canDecide />}
      </TabPanel>
    </div>
  );
}
