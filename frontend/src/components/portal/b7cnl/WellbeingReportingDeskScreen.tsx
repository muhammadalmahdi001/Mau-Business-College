// Wellbeing reporting desk: CNL-009 case statistics and CNL-010 the wellbeing report pack for leadership.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import StatisticsPanel from "./StatisticsPanel";
import ReportsPanel from "./ReportsPanel";

export default function WellbeingReportingDeskScreen() {
  const [tab, setTab] = useState("stats");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Wellbeing reporting desk"
        intro="Counselling demand and outcomes as totals only, and the report pack sent to leadership."
      />
      <Tabs
        label="Wellbeing reporting"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "stats", label: "Statistics" },
          { id: "reports", label: "Report pack" },
          { id: "issued", label: "Reports issued to me" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "stats" ? (
          <StatisticsPanel />
        ) : tab === "reports" ? (
          <ReportsPanel />
        ) : (
          <ReportsPanel readOnly />
        )}
      </TabPanel>
    </div>
  );
}
