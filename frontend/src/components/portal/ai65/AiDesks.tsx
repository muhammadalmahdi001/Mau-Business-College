// A65 AI — AI oversight desk. Routes are listed in the header of AiPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AiAllowedPanel,
  AiRulesPanel,
  DecisionLogPanel,
  EvalCasesPanel,
  GroundingPanel,
  ModelsBenchmarksPanel,
  UsageExportPanel,
} from "./AiPanels";

export function AiOversightDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab(admin ? "a65-ai-admin" : "a65-ai-trainer", "allowed");
  const tabs = [
    { id: "allowed", label: "Where AI is allowed" },
    { id: "log", label: "Decision log" },
    { id: "ground", label: "Check an answer" },
    { id: "export", label: "Usage export" },
    ...(admin
      ? [
          { id: "models", label: "Models and benchmarks" },
          { id: "eval", label: "Test questions" },
          { id: "rules", label: "Resource and tool rules" },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="AI oversight"
        intro="See where AI is allowed, why it decided what it did, and whether its answers match the course."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="AI sections" />
      <TabPanel id={tab}>
        {tab === "allowed" && <AiAllowedPanel />}
        {tab === "log" && <DecisionLogPanel />}
        {tab === "ground" && <GroundingPanel />}
        {tab === "export" && <UsageExportPanel />}
        {tab === "models" && <ModelsBenchmarksPanel />}
        {tab === "eval" && <EvalCasesPanel />}
        {tab === "rules" && <AiRulesPanel />}
      </TabPanel>
    </div>
  );
}
export const AiAdminDesk = () => <AiOversightDesk admin />;
export const AiTrainerDesk = () => <AiOversightDesk admin={false} />;
