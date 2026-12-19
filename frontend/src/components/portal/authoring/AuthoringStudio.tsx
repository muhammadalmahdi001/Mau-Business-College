// A62 CNT — the Lesson and Content Authoring studio. Choose a course and a lesson, then work on it from one screen:
// writing, notes and versions, who sees it and when, reuse and rights, quality review, translation, practice questions and export.
// Replaces the generated page cnt43-more. Real routes: see the headers of the panel files in this folder (all under /registry-cnt43).
import { useState } from "react";
import { TabPanel, Tabs, usePersistedTab } from "./tabs";
import { PageHeader } from "../ui57";
import { LessonScope } from "../ui62";
import { ActivityPanel } from "./ActivityPanels";
import {
  AnnotationsPanel,
  EditorPanel,
  SummaryGlossaryPanel,
  TextToolsPanel,
  VersionsPanel,
} from "./ContentPanels";
import {
  AccessPanel,
  ArchivePanel,
  OwnershipPanel,
  PrerequisitesPanel,
  TimePanel,
} from "./LifecyclePanels";
import { ReusePanel, RightsPanel } from "./ReusePanels";
import { ExportPanel, ReviewPanel } from "./ReviewPanels";
import { TranslationPanel } from "./TranslationPanels";

const TABS = [
  { id: "write", label: "Write" },
  { id: "tools", label: "Tables and formulas" },
  { id: "notes", label: "Notes" },
  { id: "versions", label: "Versions" },
  { id: "summary", label: "Summary and glossary" },
  { id: "access", label: "Who sees it, and when" },
  { id: "order", label: "Order and time" },
  { id: "owner", label: "Owner" },
  { id: "reuse", label: "Reuse" },
  { id: "rights", label: "Licence and sources" },
  { id: "review", label: "Quality review" },
  { id: "translate", label: "Languages" },
  { id: "practice", label: "Practice" },
  { id: "archive", label: "Archive" },
  { id: "export", label: "Export and print" },
];

export default function AuthoringStudio({ admin, storeKey }: { admin: boolean; storeKey: string }) {
  const [tab, setTab] = usePersistedTab(`a62-studio-${storeKey}`, "write");
  const [pick, setPick] = useState({ courseId: "", lessonId: "" });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Lesson authoring studio"
        intro="Choose a course and a lesson, then do everything for that lesson here: write it, keep notes, check quality, decide who sees it and when, credit sources, translate it and add practice questions."
      />
      <LessonScope value={pick} onChange={setPick}>
        {(p) => (
          <div className="space-y-3">
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Lesson authoring sections" />
            <TabPanel id={tab}>
              {tab === "write" && <EditorPanel key={p.lessonId} p={p} />}
              {tab === "tools" && <TextToolsPanel p={p} />}
              {tab === "notes" && <AnnotationsPanel p={p} />}
              {tab === "versions" && <VersionsPanel p={p} />}
              {tab === "summary" && <SummaryGlossaryPanel p={p} />}
              {tab === "access" && <AccessPanel p={p} admin={admin} />}
              {tab === "order" && (
                <>
                  <PrerequisitesPanel p={p} />
                  <TimePanel p={p} />
                </>
              )}
              {tab === "owner" && <OwnershipPanel p={p} />}
              {tab === "reuse" && <ReusePanel p={p} />}
              {tab === "rights" && <RightsPanel p={p} />}
              {tab === "review" && <ReviewPanel p={p} canReview={admin} />}
              {tab === "translate" && <TranslationPanel p={p} />}
              {tab === "practice" && <ActivityPanel p={p} />}
              {tab === "archive" && <ArchivePanel p={p} />}
              {tab === "export" && <ExportPanel p={p} canCourse={true} />}
            </TabPanel>
          </div>
        )}
      </LessonScope>
    </div>
  );
}
