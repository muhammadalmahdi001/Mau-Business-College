// A65 CMY — Competency desks. Routes are listed in CmyPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { CatalogueEditor, MicroPanel, RecordPanel } from "./CmyPanels";

export function CompetencyDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab("a65-cmy", admin ? "catalogue" : "record");
  const tabs = [
    ...(admin ? [{ id: "catalogue", label: "Competencies" }] : []),
    { id: "record", label: "Record a learner" },
    { id: "micro", label: "Microcredentials" },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Competencies"
        intro="Keep the list of competencies, record what learners can do and award microcredentials."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Competency sections" />
      <TabPanel id={tab}>
        {admin && tab === "catalogue" && <CatalogueEditor />}
        {tab === "record" && <RecordPanel />}
        {tab === "micro" && <MicroPanel canCreate={admin} />}
      </TabPanel>
    </div>
  );
}
export const AdminCompetencyAdminDesk = () => <CompetencyDesk admin />;
export const TrainerCompetencyRecordDesk = () => <CompetencyDesk admin={false} />;
