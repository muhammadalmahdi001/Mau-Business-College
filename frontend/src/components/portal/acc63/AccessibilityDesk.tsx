// A63 ACC — the accessibility desks. Replace the generated pages accreditation and accreditation-more.
// Real routes: every route under /registry-acc42 (see the headers of the panel files in this folder).
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AuditsPanel, ReportPanel, ToolsPanel } from "./Audits";
import { AtPanel, RepairQueue, ReportPanel2, WcagPanel } from "./Issues";
import { GapsPanel, LessonMediaPanel, PicturesPanel } from "./Media";
import { DocumentsPanel, TextLookPanel } from "./Reading";
import {
  AccessAuditPanel,
  ArrangementsPanel,
  FormatsPanel,
  MyArrangementsPanel,
  WhoSawPanel,
} from "./Support";

const STAFF = [
  { id: "audits", label: "Site checks" },
  { id: "tools", label: "Contrast and chart text" },
  { id: "report", label: "Report" },
  { id: "media", label: "Captions and transcripts" },
  { id: "gaps", label: "Missing alternatives" },
  { id: "pictures", label: "Picture descriptions" },
  { id: "documents", label: "Documents" },
  { id: "arrange", label: "Exam arrangements" },
  { id: "formats", label: "Other ways to be assessed" },
  { id: "issues", label: "Reported barriers" },
  { id: "at", label: "Testing with real tools" },
  { id: "wcag", label: "Standard (WCAG)" },
  { id: "privacy", label: "Who saw private details" },
  { id: "mine", label: "My text settings" },
];

export function StaffAccessibilityDesk({ audit = false }: { audit?: boolean }) {
  const [tab, setTab] = usePersistedTab("a63-access-staff", "audits");
  const tabs = audit ? STAFF : STAFF.filter((t) => t.id !== "privacy");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Accessibility and inclusive learning"
        intro="Find barriers, fix them and prove it: check the site, add captions and descriptions, arrange adjustments for exams, and track every reported problem to a fix."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Accessibility sections" />
      <TabPanel id={tab}>
        {tab === "audits" && <AuditsPanel />}
        {tab === "tools" && <ToolsPanel />}
        {tab === "report" && <ReportPanel />}
        {tab === "media" && <LessonMediaPanel />}
        {tab === "gaps" && <GapsPanel />}
        {tab === "pictures" && <PicturesPanel />}
        {tab === "documents" && <DocumentsPanel />}
        {tab === "arrange" && <ArrangementsPanel />}
        {tab === "formats" && <FormatsPanel />}
        {tab === "issues" && (
          <div className="space-y-4">
            <RepairQueue />
            <ReportPanel2 />
          </div>
        )}
        {tab === "at" && <AtPanel />}
        {tab === "wcag" && <WcagPanel />}
        {tab === "privacy" && <AccessAuditPanel />}
        {tab === "mine" && <TextLookPanel />}
      </TabPanel>
    </div>
  );
}

const LEARNER = [
  { id: "look", label: "How text looks for me" },
  { id: "arrange", label: "My exam arrangements" },
  { id: "formats", label: "Ask to be assessed another way" },
  { id: "report", label: "Report a barrier" },
  { id: "who", label: "Who saw my details" },
];

export function LearnerAccessDesk() {
  const [tab, setTab] = usePersistedTab("a63-access-learner", "look");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Learning that works for me"
        intro="Set text so it is comfortable to read, see what has been arranged for your exams, ask for another way to show what you know and tell us when something is hard to use."
      />
      <Tabs tabs={LEARNER} value={tab} onChange={setTab} label="My accessibility sections" />
      <TabPanel id={tab}>
        {tab === "look" && <TextLookPanel />}
        {tab === "arrange" && <MyArrangementsPanel />}
        {tab === "formats" && <FormatsPanel mine />}
        {tab === "report" && <ReportPanel2 />}
        {tab === "who" && <WhoSawPanel />}
      </TabPanel>
    </div>
  );
}

export const AdminAccessDeskBody = () => <StaffAccessibilityDesk audit />;
