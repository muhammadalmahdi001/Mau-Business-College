// A64 ASN — My coursework desk for learners: draft, late requests, taking back a hand-in, recordings, feedback and group sign-off.
// Real routes: the learner routes of /registry-assignments listed in the header of LearnerPanels and BriefPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { LearnerBrief } from "./BriefPanels";
import {
  DraftPanel,
  GroupSignoffPanel,
  LateWorkPanel,
  MediaAnswerPanel,
  MyFeedbackPanel,
  WithdrawPanel,
} from "./LearnerPanels";
import { MyAssignmentBar, useMyPick } from "./asnShared";

const TABS = [
  { id: "brief", label: "What it asks" },
  { id: "draft", label: "My draft" },
  { id: "media", label: "Spoken or filmed answer" },
  { id: "late", label: "Late work" },
  { id: "back", label: "Take a hand-in back" },
  { id: "feedback", label: "Feedback" },
  { id: "group", label: "Group hand-in" },
];

export function LearnerCourseworkDesk() {
  const [tab, setTab] = usePersistedTab("a64-coursework-desk", "brief");
  const pick = useMyPick("a64-my-asn");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My coursework"
        intro="Everything about getting your work in and reading the feedback: save a draft, ask for more time, take back a mistake, add a recording and see your marker’s comments."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Coursework sections" />
      <TabPanel id={tab}>
        {tab === "brief" && (
          <>
            <MyAssignmentBar pick={pick} />
            {pick.current ? <LearnerBrief assignmentId={pick.current.id} /> : null}
          </>
        )}
        {tab === "draft" && <DraftPanel pick={pick} />}
        {tab === "media" && <MediaAnswerPanel pick={pick} />}
        {tab === "late" && <LateWorkPanel pick={pick} />}
        {tab === "back" && <WithdrawPanel pick={pick} />}
        {tab === "feedback" && <MyFeedbackPanel pick={pick} />}
        {tab === "group" && <GroupSignoffPanel />}
      </TabPanel>
    </div>
  );
}
