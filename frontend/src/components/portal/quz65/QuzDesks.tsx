// A65 QUZ — Quiz question tools desk. Routes are listed in QuzPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { BankToolsPanel, KeyFixPanel } from "./QuzPanels";

export function QuizQuestionToolsDesk() {
  const [tab, setTab] = usePersistedTab("a65-quz", "bank");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Quiz question tools"
        intro="Try a question, label it, copy or retire it, and correct a wrong answer key."
      />
      <Tabs
        tabs={[
          { id: "bank", label: "Question bank" },
          { id: "key", label: "Fix an answer key" },
        ]}
        value={tab}
        onChange={setTab}
        label="Quiz tool sections"
      />
      <TabPanel id={tab}>
        {tab === "bank" && <BankToolsPanel />}
        {tab === "key" && <KeyFixPanel />}
      </TabPanel>
    </div>
  );
}
