// A65 QRV — Quality review desk. Routes are listed in QrvPanels.tsx.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { EvidenceSearchPanel, NewReviewPanel, ReviewListPanel } from "./QrvPanels";

export function QualityReviewDesk() {
  const [tab, setTab] = usePersistedTab("a65-qrv", "list");
  const [key, setKey] = useState(0);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Quality reviews"
        intro="Open reviews, decide them, follow up the corrective actions and find the evidence."
      />
      <Tabs
        tabs={[
          { id: "list", label: "Reviews" },
          { id: "new", label: "Open a review" },
          { id: "ev", label: "Find evidence" },
        ]}
        value={tab}
        onChange={setTab}
        label="Review sections"
      />
      <TabPanel id={tab}>
        {tab === "list" && <ReviewListPanel key={key} />}
        {tab === "new" && (
          <NewReviewPanel
            onOpen={() => {
              setKey((k) => k + 1);
              setTab("list");
            }}
          />
        )}
        {tab === "ev" && <EvidenceSearchPanel />}
      </TabPanel>
    </div>
  );
}
