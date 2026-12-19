// Counselling casework desk: CNL-006 support plans and CNL-008 case closure.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import SupportPlansPanel from "./SupportPlansPanel";
import ClosuresPanel from "./ClosuresPanel";
import CaseloadPanel from "./CaseloadPanel";

export default function CounsellingCaseworkDeskScreen() {
  const [tab, setTab] = useState("plans");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Counselling casework desk"
        intro="Write support plans students agree to, and close cases with the checks that protect them."
      />
      <Tabs
        label="Counselling casework"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "plans", label: "Support plans" },
          { id: "closures", label: "Closing cases" },
          { id: "load", label: "Caseload" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "plans" ? (
          <SupportPlansPanel />
        ) : tab === "closures" ? (
          <ClosuresPanel />
        ) : (
          <CaseloadPanel />
        )}
      </TabPanel>
    </div>
  );
}
