// A65 INS — Institutional reports desk. Routes are listed in the header of InsPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { RegisterDownloadsPanel, ReportCataloguePanel } from "./InsPanels";

export function InstitutionalReportsDesk() {
  const [tab, setTab] = usePersistedTab("a65-ins", "reports");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Institutional reports"
        intro="Read-only reports for managers, explained in plain words, with spreadsheet downloads."
      />
      <Tabs
        tabs={[
          { id: "reports", label: "Reports" },
          { id: "down", label: "Register downloads" },
        ]}
        value={tab}
        onChange={setTab}
        label="Report sections"
      />
      <TabPanel id={tab}>
        {tab === "reports" ? <ReportCataloguePanel /> : <RegisterDownloadsPanel />}
      </TabPanel>
    </div>
  );
}
