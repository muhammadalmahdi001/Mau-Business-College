// A64 QA — Quality Assurance and Peer Review desks. Replaces the generated pages qa and qa-more.
// Real routes: every route of /registry-qa listed in the headers of ReviewPanels, ChecklistPanels and ChangePanels.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader, type Rec } from "../ui57";
import { Go } from "../ui59";
import { usePersistedTab } from "../authoring/tabs";
import { ApprovalSettingsPanel, ChangeRequestsPanel } from "./ChangePanels";
import { FindingsPanel, PolicyCyclePanel, ReviewWorkspace } from "./ChecklistPanels";
import {
  AssignReviewPanel,
  DeadlinesPanel,
  DiscussionPanel,
  MyReviewsPanel,
  UnitQualityPanel,
} from "./ReviewPanels";

function MyReviews() {
  const [current, setCurrent] = useState<Rec | null>(null);
  const [n, setN] = useState(0);
  if (current)
    return (
      <div className="space-y-3">
        <Go quiet onClick={() => setCurrent(null)}>
          ← Back to my reviews
        </Go>
        <ReviewWorkspace
          review={current}
          onDone={() => {
            setCurrent(null);
            setN((x) => x + 1);
          }}
        />
      </div>
    );
  return <MyReviewsPanel key={n} onOpen={setCurrent} />;
}

const OFFICE_TABS = [
  { id: "mine", label: "My reviews" },
  { id: "assign", label: "Ask for a review" },
  { id: "deadlines", label: "Deadlines" },
  { id: "talk", label: "Discussion" },
  { id: "quality", label: "Unit quality" },
  { id: "access", label: "Accessibility problems" },
  { id: "policy", label: "Policy reviews" },
  { id: "units", label: "Unit changes" },
  { id: "assess", label: "Assessment changes" },
  { id: "course", label: "Course revisions" },
  { id: "settings", label: "Approval settings" },
];

export function QaOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a64-qa-office", "mine");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Quality assurance and peer review"
        intro="Ask colleagues to review work, do the reviews you were given, chase late ones, and make sure changes are approved before they go live."
      />
      <Tabs tabs={OFFICE_TABS} value={tab} onChange={setTab} label="Quality assurance sections" />
      <TabPanel id={tab}>
        {tab === "mine" && <MyReviews />}
        {tab === "assign" && <AssignReviewPanel />}
        {tab === "deadlines" && <DeadlinesPanel />}
        {tab === "talk" && <DiscussionPanel />}
        {tab === "quality" && <UnitQualityPanel />}
        {tab === "access" && <FindingsPanel />}
        {tab === "policy" && <PolicyCyclePanel />}
        {tab === "units" && <ChangeRequestsPanel subject="curriculum" canDecide />}
        {tab === "assess" && <ChangeRequestsPanel subject="assessment" canDecide />}
        {tab === "course" && <ChangeRequestsPanel subject="course" canDecide />}
        {tab === "settings" && <ApprovalSettingsPanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "mine", label: "My reviews" },
  { id: "talk", label: "Discussion" },
  { id: "access", label: "Accessibility problems" },
  { id: "assess", label: "Assessment changes" },
  { id: "course", label: "Course revisions" },
];

export function QaTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a64-qa-trainer", "mine");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Peer review and changes"
        intro="Reviews colleagues asked you to do, discussion about your materials, and requests to change an assessment or course."
      />
      <Tabs tabs={TRAINER_TABS} value={tab} onChange={setTab} label="Peer review sections" />
      <TabPanel id={tab}>
        {tab === "mine" && <MyReviews />}
        {tab === "talk" && <DiscussionPanel />}
        {tab === "access" && <FindingsPanel />}
        {tab === "assess" && <ChangeRequestsPanel subject="assessment" canDecide={false} />}
        {tab === "course" && <ChangeRequestsPanel subject="course" canDecide={false} />}
      </TabPanel>
    </div>
  );
}
