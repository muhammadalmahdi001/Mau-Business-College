// A65 GOV — Data governance desk. Routes are listed in GovPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  DictionaryPanel,
  MyStewardshipsPanel,
  OwnershipPanel,
  ReconcileHistoryPanel,
  SharingPanel,
} from "./GovPanels";

export function DataOwnershipDesk() {
  const [tab, setTab] = usePersistedTab("a65-gov", "own");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data ownership and sharing"
        intro="Who answers for each kind of data, what it contains, who it is shared with, and whether the records agree."
      />
      <Tabs
        tabs={[
          { id: "own", label: "Owners and stewards" },
          { id: "mine", label: "My stewardships" },
          { id: "dict", label: "Data dictionary" },
          { id: "share", label: "Sharing approvals" },
          { id: "rec", label: "Reconciliation history" },
        ]}
        value={tab}
        onChange={setTab}
        label="Governance sections"
      />
      <TabPanel id={tab}>
        {tab === "own" && <OwnershipPanel />}
        {tab === "mine" && <MyStewardshipsPanel />}
        {tab === "dict" && <DictionaryPanel />}
        {tab === "share" && <SharingPanel />}
        {tab === "rec" && <ReconcileHistoryPanel />}
      </TabPanel>
    </div>
  );
}
