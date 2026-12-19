// B6 data protection desk: lawful-basis register (DPR-004/007), DPIAs (DPR-035/036/037), suppliers (DPR-045/046/047), retention reviews and deletion evidence (DPR-030/031/032).
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import LawfulBasisPanel from "./LawfulBasisPanel";
import DpiaPanel from "./DpiaPanel";
import VendorPanel from "./VendorPanel";
import RetentionReviewPanel from "./RetentionReviewPanel";

export default function DataProtectionDeskScreen() {
  const [tab, setTab] = useState("basis");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data protection desk"
        intro="Why the college holds personal data, how risky each use is, who processes it for us, and when it is deleted."
      />
      <Tabs
        label="Data protection"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "basis", label: "Lawful basis" },
          { id: "dpia", label: "Risk assessments" },
          { id: "vendors", label: "Suppliers" },
          { id: "retention", label: "Retention and deletion" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "basis" ? (
          <LawfulBasisPanel />
        ) : tab === "dpia" ? (
          <DpiaPanel />
        ) : tab === "vendors" ? (
          <VendorPanel />
        ) : (
          <RetentionReviewPanel />
        )}
      </TabPanel>
    </div>
  );
}
