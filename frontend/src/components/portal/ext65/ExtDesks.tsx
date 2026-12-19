// A65 EXT — Extension tools desk. Routes are listed in ExtPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { EffectivePoliciesPanel, RecordFieldsPanel, TablesPanel, UpgradePanel } from "./ExtPanels";

export function ExtensionToolsDesk() {
  const [tab, setTab] = usePersistedTab("a65-ext", "fields");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Extension tools"
        intro="Upgrade extensions, fill in extra details on records, see which settings apply and export activity."
      />
      <Tabs
        tabs={[
          { id: "fields", label: "Extra details" },
          { id: "pol", label: "Settings that apply" },
          { id: "tab", label: "Exports" },
          { id: "up", label: "Upgrade an extension" },
        ]}
        value={tab}
        onChange={setTab}
        label="Extension sections"
      />
      <TabPanel id={tab}>
        {tab === "fields" && <RecordFieldsPanel />}
        {tab === "pol" && <EffectivePoliciesPanel />}
        {tab === "tab" && <TablesPanel />}
        {tab === "up" && <UpgradePanel />}
      </TabPanel>
    </div>
  );
}
