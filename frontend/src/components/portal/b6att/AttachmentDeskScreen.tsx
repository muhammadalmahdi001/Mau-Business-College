// B6 attachment agreements and review desk: ATT-005 agreements, ATT-008 logbook review, ATT-016 placement outcomes.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import AgreementsPanel from "./AgreementsPanel";
import LogbookPanel from "./LogbookPanel";
import OutcomesPanel from "./OutcomesPanel";

export default function AttachmentDeskScreen() {
  const [tab, setTab] = useState("agreements");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attachment desk"
        intro="Get every placement signed before it starts, chase logbooks that have gone quiet, and see how placements turned out."
      />
      <Tabs
        label="Attachment"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "agreements", label: "Agreements" },
          { id: "logbooks", label: "Logbook review" },
          { id: "outcomes", label: "Outcomes" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "agreements" ? (
          <AgreementsPanel />
        ) : tab === "logbooks" ? (
          <LogbookPanel />
        ) : (
          <OutcomesPanel />
        )}
      </TabPanel>
    </div>
  );
}
