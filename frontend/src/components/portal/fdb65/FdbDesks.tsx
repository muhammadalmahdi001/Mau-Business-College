// A65 FDB — Feedback Desk: replaces the generated feedback pages. Routes are listed in the headers of FdbLearner and FdbQuality.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AfterAssessmentSurvey,
  AssessmentSurveySummary,
  ResourceFeedbackForm,
  ResourceFeedbackSummary,
} from "./FdbLearner";
import {
  CourseReviewPanel,
  ExperienceReportPanel,
  ExportAndActionPanel,
  LessonAlertsPanel,
  ReflectionLinksPanel,
  SatisfactionPanel,
  TrailPanel,
} from "./FdbQuality";

const ADMIN = [
  { id: "ask", label: "Ask everyone" },
  { id: "act", label: "Export and act" },
  { id: "assess", label: "Assessment feedback" },
  { id: "res", label: "Resource feedback" },
  { id: "review", label: "Course review" },
  { id: "alerts", label: "Lesson alerts" },
  { id: "exp", label: "Learner experience" },
  { id: "trail", label: "Audit trail" },
];
export function FeedbackQualityDesk() {
  const [tab, setTab] = usePersistedTab("a65-fdb-admin", "ask");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Feedback and quality"
        intro="Ask for feedback, read it, turn it into actions and keep a trail of everything done."
      />
      <Tabs tabs={ADMIN} value={tab} onChange={setTab} label="Feedback sections" />
      <TabPanel id={tab}>
        {tab === "ask" && <SatisfactionPanel />}
        {tab === "act" && <ExportAndActionPanel />}
        {tab === "assess" && <AssessmentSurveySummary />}
        {tab === "res" && <ResourceFeedbackSummary />}
        {tab === "review" && <CourseReviewPanel />}
        {tab === "alerts" && <LessonAlertsPanel />}
        {tab === "exp" && <ExperienceReportPanel />}
        {tab === "trail" && <TrailPanel />}
      </TabPanel>
    </div>
  );
}
const TRAINER = [
  { id: "assess", label: "Assessment feedback" },
  { id: "res", label: "Resource feedback" },
  { id: "refl", label: "Reflect on feedback" },
  { id: "act", label: "Export and act" },
  { id: "alerts", label: "Lesson alerts" },
];
export function FeedbackTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-fdb-trainer", "assess");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Feedback on my teaching"
        intro="Read what learners said about your assessments and resources, and record what you did about it."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="Feedback sections" />
      <TabPanel id={tab}>
        {tab === "assess" && <AssessmentSurveySummary />}
        {tab === "res" && <ResourceFeedbackSummary />}
        {tab === "refl" && <ReflectionLinksPanel />}
        {tab === "act" && <ExportAndActionPanel />}
        {tab === "alerts" && <LessonAlertsPanel />}
      </TabPanel>
    </div>
  );
}
const STUDENT = [
  { id: "assess", label: "After an assessment" },
  { id: "res", label: "About a resource" },
];
export function FeedbackLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a65-fdb-student", "assess");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Give feedback"
        intro="Tell the college how an assessment went or what is wrong with a resource."
      />
      <Tabs tabs={STUDENT} value={tab} onChange={setTab} label="Feedback sections" />
      <TabPanel id={tab}>
        {tab === "assess" && <AfterAssessmentSurvey />}
        {tab === "res" && <ResourceFeedbackForm />}
      </TabPanel>
    </div>
  );
}
