// A62 AI — the AI Content and Review desk. Replaces the generated page ai46-more.
// Real routes: every route under /registry-ai46 (see the headers of the panel files in this folder).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AnalysisPanels } from "./index-parts";
import {
  PlanApprovalsPanel,
  AssessmentApprovalsPanel,
  OutcomeMappingPanel,
} from "./ApprovalPanels";
import { ClassInsightPanel, LearnerInsightPanel } from "./AnalysisPanels";
import {
  FlashcardsPanel,
  ComparisonsPanel,
  LessonDraftPanel,
  StudyNotesPanel,
  SummariesPanel,
  WorkedExamplesPanel,
} from "./GeneratePanels";
import { RecommendationsPanel, TranscriptsPanel, TranslationsPanel } from "./MediaPanels";
import { CourseScope } from "./parts";
import {
  FairnessPanel,
  HelpGapsPanel,
  LanguageUsePanel,
  SearchOpenedPanel,
  SupportQueuePanel,
} from "./ServicePanels";

const TABS = [
  { id: "cards", label: "Flashcards" },
  { id: "summary", label: "Revision summaries" },
  { id: "compare", label: "Compare ideas" },
  { id: "example", label: "Worked examples" },
  { id: "notes", label: "Study notes" },
  { id: "draft", label: "Lesson drafts" },
  { id: "translate", label: "Translations" },
  { id: "transcripts", label: "Transcripts and captions" },
  { id: "resources", label: "Extra reading" },
  { id: "plans", label: "Plan approvals" },
  { id: "assess", label: "Assessment approvals" },
  { id: "outcomes", label: "Outcome mapping" },
  { id: "material", label: "Check the material" },
  { id: "learner", label: "One learner" },
  { id: "class", label: "The class" },
  { id: "support", label: "Support queue" },
  { id: "gaps", label: "Help gaps" },
  { id: "language", label: "Languages" },
  { id: "fair", label: "Fairness" },
  { id: "opened", label: "Search use" },
];
const SERVICE = new Set(["support", "gaps", "language", "fair", "opened"]);

export default function AiDesk() {
  const [tab, setTab] = usePersistedTab("a62-ai-desk", "cards");
  return (
    <div className="space-y-4">
      <PageHeader
        title="AI content and review"
        intro="Use AI to draft study material, captions and summaries, and to check courses and learners. Everything it produces is a draft that a person reads and approves."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="AI sections" />
      <TabPanel id={tab}>
        {SERVICE.has(tab) ? (
          <>
            {tab === "support" && <SupportQueuePanel />}
            {tab === "gaps" && <HelpGapsPanel />}
            {tab === "language" && <LanguageUsePanel />}
            {tab === "fair" && <FairnessPanel />}
            {tab === "opened" && <SearchOpenedPanel />}
          </>
        ) : (
          <CourseScope>
            {(s) => (
              <>
                {tab === "cards" && <FlashcardsPanel s={s} />}
                {tab === "summary" && <SummariesPanel s={s} />}
                {tab === "compare" && <ComparisonsPanel s={s} />}
                {tab === "example" && <WorkedExamplesPanel s={s} />}
                {tab === "notes" && <StudyNotesPanel s={s} />}
                {tab === "draft" && <LessonDraftPanel s={s} />}
                {tab === "translate" && <TranslationsPanel s={s} />}
                {tab === "transcripts" && <TranscriptsPanel s={s} />}
                {tab === "resources" && <RecommendationsPanel s={s} />}
                {tab === "plans" && <PlanApprovalsPanel courseId={s.courseId} />}
                {tab === "assess" && <AssessmentApprovalsPanel courseId={s.courseId} />}
                {tab === "outcomes" && <OutcomeMappingPanel s={s} />}
                {tab === "material" && <AnalysisPanels s={s} />}
                {tab === "learner" && <LearnerInsightPanel s={s} />}
                {tab === "class" && <ClassInsightPanel s={s} />}
              </>
            )}
          </CourseScope>
        )}
      </TabPanel>
    </div>
  );
}
