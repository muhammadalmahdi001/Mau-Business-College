// A65 MDL — Early-warning model desk. Routes are listed in MdlPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { FairnessPanel, ModelPanel, ScoresPanel } from "./MdlPanels";

export function EarlyWarningModelDesk({ readOnly = false }: { readOnly?: boolean }) {
  const [tab, setTab] = usePersistedTab("a65-mdl", "scores");
  const tabs = readOnly
    ? [{ id: "scores", label: "Scores" }]
    : [
        { id: "scores", label: "Scores" },
        { id: "model", label: "Model health" },
        { id: "fair", label: "Fairness" },
      ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Early-warning model"
        intro="Who may not finish, why the model thinks so, and whether the model can be trusted."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Model sections" />
      <TabPanel id={tab}>
        {tab === "scores" && <ScoresPanel />}
        {!readOnly && tab === "model" && <ModelPanel />}
        {!readOnly && tab === "fair" && <FairnessPanel />}
      </TabPanel>
    </div>
  );
}
export const TrainerScoresDesk = () => <EarlyWarningModelDesk readOnly />;
