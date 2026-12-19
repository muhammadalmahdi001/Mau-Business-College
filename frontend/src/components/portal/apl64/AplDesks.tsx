// A64 APL — Appeals and Academic Reviews desks. Replaces the generated pages apl40 and apl40-more.
// Real routes: every route of /registry-apl40 listed in the headers of LearnerPanels and StaffPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ClarificationPanel,
  EvidencePanel,
  MarkingReviewPanel,
  WindowPanel,
} from "./LearnerPanels";
import {
  AnswerQuestionsPanel,
  AppealReportPanel,
  AppealRetentionPanel,
  AssignReviewerPanel,
  ConfidentialPanel,
  MyCasesPanel,
  OutcomePanel,
  WorkflowPanel,
} from "./StaffPanels";

const LEARNER_TABS = [
  { id: "window", label: "Can I appeal?" },
  { id: "ask", label: "Ask about a grade" },
  { id: "review", label: "Marking review" },
  { id: "evidence", label: "My appeals and evidence" },
];

export function AppealsLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-apl-learner", "window");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Appeals and grade questions"
        intro="If a result does not look right, start by asking how it was worked out. If you still disagree, ask for a marking review and attach your evidence."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Appeals sections" />
      <TabPanel id={tab}>
        {tab === "window" && <WindowPanel />}
        {tab === "ask" && <ClarificationPanel />}
        {tab === "review" && <MarkingReviewPanel />}
        {tab === "evidence" && <EvidencePanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "questions", label: "Grade questions" },
  { id: "cases", label: "Appeals I review" },
];

export function AppealsTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a64-apl-trainer", "questions");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Appeals and grade questions"
        intro="Answer learners’ questions about their grades and see the appeals assigned to you."
      />
      <Tabs tabs={TRAINER_TABS} value={tab} onChange={setTab} label="Appeals sections" />
      <TabPanel id={tab}>
        {tab === "questions" && <AnswerQuestionsPanel />}
        {tab === "cases" && <MyCasesPanel />}
      </TabPanel>
    </div>
  );
}

const OFFICE_TABS = [
  { id: "questions", label: "Grade questions" },
  { id: "mine", label: "Appeals I review" },
  { id: "assign", label: "Assign a reviewer" },
  { id: "outcome", label: "Tell the learner" },
  { id: "confidential", label: "Confidential" },
  { id: "report", label: "Report" },
  { id: "retention", label: "Keeping records" },
  { id: "workflow", label: "Stages and deadlines" },
];

export function AppealsOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a64-apl-office", "assign");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Appeals office"
        intro="Make sure every appeal gets a fair reviewer and a decision on time, tell learners the outcome, protect sensitive cases, and report on how appeals are going."
      />
      <Tabs tabs={OFFICE_TABS} value={tab} onChange={setTab} label="Appeals office sections" />
      <TabPanel id={tab}>
        {tab === "questions" && <AnswerQuestionsPanel />}
        {tab === "mine" && <MyCasesPanel />}
        {tab === "assign" && <AssignReviewerPanel />}
        {tab === "outcome" && <OutcomePanel />}
        {tab === "confidential" && <ConfidentialPanel />}
        {tab === "report" && <AppealReportPanel />}
        {tab === "retention" && <AppealRetentionPanel />}
        {tab === "workflow" && <WorkflowPanel />}
      </TabPanel>
    </div>
  );
}
