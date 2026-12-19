// A64 ASN — Assignments and Coursework desk for staff. Replaces the generated page assignments-hub.
// Real routes: every route of /registry-assignments listed in the headers of BriefPanels, MarkingSetupPanels, AllocationPanels, ScriptPanels and OfficePanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AllocatePanel, DoubleMarkPanel, MyMarkingPanel, ReassignPanel } from "./AllocationPanels";
import { AttachmentsPanel, ObjectivesPanel } from "./BriefPanels";
import { AnonymousMarkersPanel, BlindMarkingPanel, MarkingGuidePanel } from "./MarkingSetupPanels";
import { ExportPanel, LateQueuePanel, RetentionPanel, WithdrawalsPanel } from "./OfficePanels";
import { InlineCommentsPanel, MarkWithGuidePanel, RecordedFeedbackPanel } from "./ScriptPanels";
import { StaffAssignmentBar, useStaffAssignment } from "./asnShared";

const TABS = [
  { id: "objectives", label: "Objectives" },
  { id: "attachments", label: "Files and links" },
  { id: "guide", label: "Marking guide" },
  { id: "blind", label: "Blind marking" },
  { id: "markers", label: "Marker names" },
  { id: "allocate", label: "Share out marking" },
  { id: "mine", label: "My marking" },
  { id: "move", label: "Move a job" },
  { id: "mark", label: "Mark a script" },
  { id: "comments", label: "Comment on words" },
  { id: "recorded", label: "Recorded feedback" },
  { id: "double", label: "Two markers" },
  { id: "late", label: "Late requests" },
  { id: "withdrawn", label: "Taken back" },
  { id: "export", label: "Download marks" },
  { id: "retention", label: "Keeping work" },
];

export function StaffAssignmentsDesk() {
  const [tab, setTab] = usePersistedTab("a64-assignments-desk", "objectives");
  const pick = useStaffAssignment("a64-asn");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assignments and coursework"
        intro="Set up an assignment, mark it fairly, give feedback, decide on late work and look after what learners handed in. Choose the course and assignment first; most tabs are about that one assignment."
      />
      <StaffAssignmentBar pick={pick} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Assignment sections" />
      <TabPanel id={tab}>
        {tab === "objectives" && <ObjectivesPanel pick={pick} />}
        {tab === "attachments" && <AttachmentsPanel pick={pick} />}
        {tab === "guide" && <MarkingGuidePanel pick={pick} />}
        {tab === "blind" && <BlindMarkingPanel pick={pick} />}
        {tab === "markers" && <AnonymousMarkersPanel pick={pick} />}
        {tab === "allocate" && <AllocatePanel pick={pick} />}
        {tab === "mine" && <MyMarkingPanel pick={pick} />}
        {tab === "move" && <ReassignPanel pick={pick} />}
        {tab === "mark" && <MarkWithGuidePanel pick={pick} />}
        {tab === "comments" && <InlineCommentsPanel pick={pick} />}
        {tab === "recorded" && <RecordedFeedbackPanel pick={pick} />}
        {tab === "double" && <DoubleMarkPanel pick={pick} />}
        {tab === "late" && <LateQueuePanel pick={pick} />}
        {tab === "withdrawn" && <WithdrawalsPanel pick={pick} />}
        {tab === "export" && <ExportPanel pick={pick} />}
        {tab === "retention" && <RetentionPanel pick={pick} />}
      </TabPanel>
    </div>
  );
}
