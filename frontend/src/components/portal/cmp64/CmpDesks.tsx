// A64 CMP — Competency and Curriculum Mapping desks. Replaces the generated pages cmp38 and cmp38-more.
// Real routes: every route of /registry-cmp38 listed in the headers of MapPanels and AssurancePanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  CurriculumDocumentsPanel,
  ModerationPanel,
  MyDocumentsPanel,
  MyReassessmentsPanel,
  ReassessmentQueuePanel,
  ScalesPanel,
} from "./AssurancePanels";
import { PrerequisitesPanel, ProgrammeOutcomesPanel, UnitCoveragePanel } from "./MapPanels";

const STAFF_TABS = [
  { id: "programme", label: "Programme outcomes" },
  { id: "coverage", label: "Unit coverage" },
  { id: "prereq", label: "Prerequisites" },
  { id: "queue", label: "Reassessment requests" },
  { id: "moderation", label: "Moderation" },
  { id: "scales", label: "Grading scales" },
  { id: "docs", label: "Curriculum documents" },
];

export function CurriculumStaffDesk({ office }: { office: boolean }) {
  const [tab, setTab] = usePersistedTab(office ? "a64-cmp-office" : "a64-cmp-trainer", "coverage");
  const tabs = office
    ? STAFF_TABS
    : STAFF_TABS.filter((t) => t.id !== "programme" && t.id !== "scales");
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Competency and curriculum"
        intro="Make sure every outcome is taught and assessed, set what must be learned first, give learners a fair second chance and have judgements checked by a second person."
      />
      <Tabs tabs={tabs} value={active} onChange={setTab} label="Curriculum sections" />
      <TabPanel id={active}>
        {active === "programme" && <ProgrammeOutcomesPanel />}
        {active === "coverage" && <UnitCoveragePanel />}
        {active === "prereq" && <PrerequisitesPanel />}
        {active === "queue" && <ReassessmentQueuePanel />}
        {active === "moderation" && <ModerationPanel />}
        {active === "scales" && <ScalesPanel />}
        {active === "docs" && <CurriculumDocumentsPanel canEdit={office} />}
      </TabPanel>
    </div>
  );
}

export const CurriculumOfficeDesk = () => <CurriculumStaffDesk office />;
export const CurriculumTrainerDesk = () => <CurriculumStaffDesk office={false} />;

const LEARNER_TABS = [
  { id: "again", label: "Another try" },
  { id: "docs", label: "Curriculum documents" },
];

export function CurriculumLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-cmp-learner", "again");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My competence"
        intro="Ask to be assessed again on a competency you have not reached yet, and read the official documents for your programme."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="My competence sections" />
      <TabPanel id={tab}>
        {tab === "again" && <MyReassessmentsPanel />}
        {tab === "docs" && <MyDocumentsPanel />}
      </TabPanel>
    </div>
  );
}
