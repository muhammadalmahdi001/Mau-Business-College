// Quality assurance desk: QMS-007 observations, QMS-013 results checks, QMS-020 policy reviews, QMS-029 audit closure, QMS-033 evidence register.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import ObservationsPanel from "./ObservationsPanel";
import ResultsChecksPanel from "./ResultsChecksPanel";
import PolicyReviewsPanel from "./PolicyReviewsPanel";
import AuditClosurePanel from "./AuditClosurePanel";
import EvidencePanel from "./EvidencePanel";
import ObservationPlanPanel from "./ObservationPlanPanel";

const TABS = [
  { id: "observations", label: "Teaching observations" },
  { id: "plan", label: "Observation plan" },
  { id: "results", label: "Results checks" },
  { id: "policies", label: "Policy reviews" },
  { id: "audits", label: "Audit closure" },
  { id: "evidence", label: "Evidence register" },
];

export default function QualityAssuranceDeskScreen() {
  const [tab, setTab] = useState("observations");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Quality assurance desk"
        intro="Watch teaching, check that results look sound, keep policies reviewed, close audit findings properly and keep the evidence for inspectors."
      />
      <Tabs label="Quality assurance" value={tab} onChange={setTab} tabs={TABS} />
      <TabPanel id={tab}>
        {tab === "observations" ? (
          <ObservationsPanel />
        ) : tab === "plan" ? (
          <ObservationPlanPanel />
        ) : tab === "results" ? (
          <ResultsChecksPanel />
        ) : tab === "policies" ? (
          <PolicyReviewsPanel />
        ) : tab === "audits" ? (
          <AuditClosurePanel />
        ) : (
          <EvidencePanel />
        )}
      </TabPanel>
    </div>
  );
}
