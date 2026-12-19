// A64 FIL — File Management, Library and Translation desks. Replaces the generated pages fil38 and fil38-more.
// Real routes: every route of /registry-fil38 listed in the headers of FilesPanels, LibraryPanels and TranslationPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  DeliveriesPanel,
  MediaJobsPanel,
  PreviewPanel,
  SecureLinkPanel,
  SharedFilesPanel,
} from "./FilesPanels";
import {
  BibliographyPanel,
  CitePanel,
  GuidesPanel,
  OpenCollectionPanel,
  SimilarityPanel,
} from "./LibraryPanels";
import {
  CoveragePanel,
  LanguagePreviewPanel,
  ReviewQueuePanel,
  TranslateQuestionPanel,
} from "./TranslationPanels";

const STAFF_TABS = [
  { id: "shared", label: "Course files" },
  { id: "link", label: "Secure links" },
  { id: "preview", label: "Preview a file" },
  { id: "jobs", label: "Shrink and convert" },
  { id: "deliveries", label: "Who opened what" },
  { id: "guides", label: "Guides" },
  { id: "cite", label: "Cite a source" },
  { id: "bib", label: "Reference list" },
  { id: "open", label: "Open materials" },
  { id: "similarity", label: "Similarity" },
  { id: "translate", label: "Translate a question" },
  { id: "queue", label: "Translation review" },
  { id: "coverage", label: "Translation coverage" },
  { id: "langview", label: "Preview a language" },
];

export function FilStaffDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab(admin ? "a64-fil-admin" : "a64-fil-trainer", "shared");
  const tabs = admin ? STAFF_TABS : STAFF_TABS.filter((t) => t.id !== "deliveries");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Files, library and translation"
        intro="Share files with courses, send them safely, shrink big media, help learners reference properly, and make questions available in more languages."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="File and library sections" />
      <TabPanel id={tab}>
        {tab === "shared" && <SharedFilesPanel staff />}
        {tab === "link" && <SecureLinkPanel />}
        {tab === "preview" && <PreviewPanel />}
        {tab === "jobs" && <MediaJobsPanel />}
        {tab === "deliveries" && <DeliveriesPanel />}
        {tab === "guides" && <GuidesPanel staff />}
        {tab === "cite" && <CitePanel />}
        {tab === "bib" && <BibliographyPanel />}
        {tab === "open" && <OpenCollectionPanel staff />}
        {tab === "similarity" && <SimilarityPanel />}
        {tab === "translate" && <TranslateQuestionPanel />}
        {tab === "queue" && <ReviewQueuePanel />}
        {tab === "coverage" && <CoveragePanel />}
        {tab === "langview" && <LanguagePreviewPanel />}
      </TabPanel>
    </div>
  );
}

const LEARNER_TABS = [
  { id: "shared", label: "Course files" },
  { id: "guides", label: "Study guides" },
  { id: "cite", label: "Cite a source" },
  { id: "bib", label: "Reference list" },
  { id: "open", label: "Open materials" },
  { id: "similarity", label: "Similarity scores" },
];

export function FilLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-fil-learner", "shared");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Files and study help"
        intro="Files your trainers shared, guides on studying and referencing, and tools to cite your sources correctly."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Study help sections" />
      <TabPanel id={tab}>
        {tab === "shared" && <SharedFilesPanel staff={false} />}
        {tab === "guides" && <GuidesPanel staff={false} />}
        {tab === "cite" && <CitePanel />}
        {tab === "bib" && <BibliographyPanel />}
        {tab === "open" && <OpenCollectionPanel staff={false} />}
        {tab === "similarity" && <SimilarityPanel />}
      </TabPanel>
    </div>
  );
}

export const FilAdminDesk = () => <FilStaffDesk admin />;
export const FilTrainerDesk = () => <FilStaffDesk admin={false} />;
