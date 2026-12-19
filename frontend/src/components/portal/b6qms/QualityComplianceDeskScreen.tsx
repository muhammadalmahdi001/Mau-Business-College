// B6 quality and compliance desk: QMS-002 objectives, TVC-007 regulatory calendar, TVC-029 ODeL service incidents.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import ObjectivesPanel from "./ObjectivesPanel";
import DeadlinesPanel from "./DeadlinesPanel";
import IncidentsPanel from "./IncidentsPanel";

export default function QualityComplianceDeskScreen() {
  const [tab, setTab] = useState("objectives");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Quality and compliance desk"
        intro="What we promised to improve, what we owe regulators and when, and how often our online services failed learners."
      />
      <Tabs
        label="Quality and compliance"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "objectives", label: "Quality objectives" },
          { id: "deadlines", label: "Regulatory calendar" },
          { id: "incidents", label: "Online service incidents" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "objectives" ? (
          <ObjectivesPanel />
        ) : tab === "deadlines" ? (
          <DeadlinesPanel />
        ) : (
          <IncidentsPanel />
        )}
      </TabPanel>
    </div>
  );
}
