// A64 SKL — Digital Skills and Practice Activities desks. Replaces the generated pages skl42 and skl42-more.
// Real routes: every route of /registry-skl42 listed in the headers of ActivityPanels and LearnPanels (the runner callback is called by the runner service itself and has no screen).
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { ActivitiesPanel, AuthorPanel, GradingPanel, MyAttemptsPanel } from "./ActivityPanels";
import {
  MasteryPanel,
  PracticeReportPanel,
  RunnersPanel,
  SkillLessonsPanel,
  ToolsPanel,
} from "./LearnPanels";

const LEARNER_TABS = [
  { id: "practice", label: "Practice" },
  { id: "tools", label: "Practice tools" },
  { id: "lessons", label: "Skill lessons" },
  { id: "attempts", label: "My attempts" },
  { id: "mastery", label: "My skills" },
];

export function SkillsLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-skl-learner", "practice");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Skills practice"
        intro="Practise digital and workplace skills with instant feedback: quizzes, formulas, referencing, accounting and code. Try again until it clicks."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Skills sections" />
      <TabPanel id={tab}>
        {tab === "practice" && <ActivitiesPanel />}
        {tab === "tools" && <ToolsPanel />}
        {tab === "lessons" && <SkillLessonsPanel />}
        {tab === "attempts" && <MyAttemptsPanel />}
        {tab === "mastery" && <MasteryPanel staff={false} />}
      </TabPanel>
    </div>
  );
}

const STAFF_TABS = [
  { id: "author", label: "Write an activity" },
  { id: "grading", label: "Marking" },
  { id: "mastery", label: "Skill mastery" },
  { id: "report", label: "Report" },
  { id: "tools", label: "Practice tools" },
];

export function SkillsStaffDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab(admin ? "a64-skl-admin" : "a64-skl-trainer", "author");
  const tabs = admin ? [...STAFF_TABS, { id: "runners", label: "Code runners" }] : STAFF_TABS;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Skills practice"
        intro="Write practice activities with answer keys, mark the ones that need a person, and see which skills your learners are building."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Skills sections" />
      <TabPanel id={tab}>
        {tab === "author" && <AuthorPanel />}
        {tab === "grading" && <GradingPanel />}
        {tab === "mastery" && <MasteryPanel staff />}
        {tab === "report" && <PracticeReportPanel />}
        {tab === "tools" && <ToolsPanel />}
        {tab === "runners" && <RunnersPanel />}
      </TabPanel>
    </div>
  );
}

export const SkillsAdminDesk = () => <SkillsStaffDesk admin />;
export const SkillsTrainerDesk = () => <SkillsStaffDesk admin={false} />;
