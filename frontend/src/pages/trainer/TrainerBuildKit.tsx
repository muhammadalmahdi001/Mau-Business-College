// A60 EXTN011-EXTN015 — the trainer's build kit: start a course from a template, build assessment blueprints, check a mark against a grading scale, set course-level policies and run reports.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import CourseTemplatesPanel from "../../components/portal/custom/CourseTemplatesPanel";
import AssessmentTemplatesPanel from "../../components/portal/custom/AssessmentTemplatesPanel";
import GradingScalesPanel from "../../components/portal/custom/GradingScalesPanel";
import LearningPoliciesPanel from "../../components/portal/custom/LearningPoliciesPanel";
import ReportBuilderPanel from "../../components/portal/custom/ReportBuilderPanel";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const TABS = [
  { id: "course", label: "Course templates" },
  { id: "assess", label: "Assessment blueprints" },
  { id: "policy", label: "My course policies" },
  { id: "grading", label: "Grading scales" },
  { id: "report", label: "My reports" },
];

export default function TrainerBuildKit() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.build-kit.tab", "course");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Build kit"
        intro="Start a new course from a template, plan an assessment before you write it, adjust the rules for your own course and build reports for your classes."
      />
      <div className="mt-4">
        <PortalSection title="Build">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Build kit sections" />
          <TabPanel id={tab}>
            {tab === "course" && <CourseTemplatesPanel source="trainer" />}
            {tab === "assess" && <AssessmentTemplatesPanel />}
            {tab === "policy" && <LearningPoliciesPanel source="trainer" />}
            {tab === "grading" && <GradingScalesPanel canEdit={false} />}
            {tab === "report" && <ReportBuilderPanel />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
