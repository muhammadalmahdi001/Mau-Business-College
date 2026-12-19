// A60 EXTN009-EXTN018 — the customisation desk: activity types, reports, course and assessment templates, grading scales, learning policies, custom fields, notification wording and future languages.
// Routes are under /registry-extn44. Each tab is a working screen, not a generic form.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import ActivityTypesPanel from "../../components/portal/custom/ActivityTypesPanel";
import ReportBuilderPanel from "../../components/portal/custom/ReportBuilderPanel";
import CourseTemplatesPanel from "../../components/portal/custom/CourseTemplatesPanel";
import AssessmentTemplatesPanel from "../../components/portal/custom/AssessmentTemplatesPanel";
import GradingScalesPanel from "../../components/portal/custom/GradingScalesPanel";
import LearningPoliciesPanel from "../../components/portal/custom/LearningPoliciesPanel";
import MetaFieldsPanel from "../../components/portal/custom/MetaFieldsPanel";
import NotificationTemplatesPanel from "../../components/portal/custom/NotificationTemplatesPanel";
import LocalesPanel from "../../components/portal/custom/LocalesPanel";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const TABS = [
  { id: "grading", label: "Grading scales" },
  { id: "policy", label: "Learning policies" },
  { id: "course", label: "Course templates" },
  { id: "assess", label: "Assessment blueprints" },
  { id: "activity", label: "Activity types" },
  { id: "report", label: "Reports" },
  { id: "fields", label: "Custom fields" },
  { id: "notify", label: "Notification wording" },
  { id: "lang", label: "Future languages" },
];

export default function AdminCustomiseDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.customise-desk.tab", "grading");
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Customisation desk"
        intro="Shape the platform to the college: grading scales, policies, templates, your own activity types and fields, the wording of notifications, and the languages to come."
      />
      <div className="mt-4">
        <PortalSection title="Customise">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Customisation sections" />
          <TabPanel id={tab}>
            {tab === "grading" && <GradingScalesPanel />}
            {tab === "policy" && <LearningPoliciesPanel source="admin" />}
            {tab === "course" && <CourseTemplatesPanel source="admin" />}
            {tab === "assess" && <AssessmentTemplatesPanel />}
            {tab === "activity" && <ActivityTypesPanel />}
            {tab === "report" && <ReportBuilderPanel />}
            {tab === "fields" && <MetaFieldsPanel />}
            {tab === "notify" && <NotificationTemplatesPanel />}
            {tab === "lang" && <LocalesPanel />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
