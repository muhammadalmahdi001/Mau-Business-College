// A65 REG — Compliance evidence desk. Routes are listed in RegPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AccessEvidencePanel,
  AssessmentMapPanel,
  TestEvidencePanel,
  UnitCoveragePanel,
} from "./RegPanels";

export function ComplianceEvidenceDesk() {
  const [tab, setTab] = usePersistedTab("a65-reg", "map");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Compliance evidence"
        intro="Link assessments to requirements, see gaps by unit, and keep test evidence for inspectors."
      />
      <Tabs
        tabs={[
          { id: "map", label: "Assessments to requirements" },
          { id: "cov", label: "Unit coverage" },
          { id: "acc", label: "Access control" },
          { id: "sec", label: "Security tests" },
          { id: "a11y", label: "Accessibility tests" },
        ]}
        value={tab}
        onChange={setTab}
        label="Evidence sections"
      />
      <TabPanel id={tab}>
        {tab === "map" && <AssessmentMapPanel />}
        {tab === "cov" && <UnitCoveragePanel />}
        {tab === "acc" && <AccessEvidencePanel />}
        {tab === "sec" && <TestEvidencePanel family="security" />}
        {tab === "a11y" && <TestEvidencePanel family="accessibility" />}
      </TabPanel>
    </div>
  );
}
