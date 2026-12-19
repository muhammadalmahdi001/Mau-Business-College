// A65 QBN — Question quality desk. Routes are listed in QbnPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { ItemQualityPanel, PaperCoveragePanel, UnitConcernsPanel } from "./QbnPanels";

export function QuestionQualityDesk() {
  const [tab, setTab] = usePersistedTab("a65-qbn", "item");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Question quality"
        intro="See how questions perform, review them for fairness and accessibility, and find weak or repeated items."
      />
      <Tabs
        tabs={[
          { id: "item", label: "One question" },
          { id: "unit", label: "Whole unit" },
          { id: "cov", label: "Paper coverage" },
        ]}
        value={tab}
        onChange={setTab}
        label="Quality sections"
      />
      <TabPanel id={tab}>
        {tab === "item" && <ItemQualityPanel />}
        {tab === "unit" && <UnitConcernsPanel />}
        {tab === "cov" && <PaperCoveragePanel />}
      </TabPanel>
    </div>
  );
}
