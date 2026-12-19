// A64 LIV — Live Class Operations desks. Replaces the generated page live-ops.
// Real routes: every route of /live-ops listed in the header of LivePanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ChangesPanel,
  CohostsPanel,
  HandsPanel,
  LinkLessonsPanel,
  RecordingPanel,
  RemovalsPanel,
} from "./LivePanels";

const STAFF_TABS = [
  { id: "hands", label: "Raised hands" },
  { id: "cohosts", label: "Co-hosts" },
  { id: "removals", label: "Removing someone" },
  { id: "recording", label: "Recording" },
  { id: "lessons", label: "Link to a lesson" },
  { id: "changes", label: "What changed" },
];

export function LiveStaffDesk() {
  const [tab, setTab] = usePersistedTab("a64-liv-staff", "hands");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Running live classes"
        intro="Manage the people in a live class, share the recording afterwards and link the class to its lesson."
      />
      <Tabs tabs={STAFF_TABS} value={tab} onChange={setTab} label="Live class sections" />
      <TabPanel id={tab}>
        {tab === "hands" && <HandsPanel staff />}
        {tab === "cohosts" && <CohostsPanel />}
        {tab === "removals" && <RemovalsPanel />}
        {tab === "recording" && <RecordingPanel />}
        {tab === "lessons" && <LinkLessonsPanel staff />}
        {tab === "changes" && <ChangesPanel />}
      </TabPanel>
    </div>
  );
}

const LEARNER_TABS = [
  { id: "hand", label: "Raise my hand" },
  { id: "lessons", label: "Classes for a lesson" },
];

export function LiveLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-liv-learner", "hand");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Live class help"
        intro="Raise your hand without interrupting, and find the live classes that go with a lesson."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Live class help sections" />
      <TabPanel id={tab}>
        {tab === "hand" && <HandsPanel staff={false} />}
        {tab === "lessons" && <LinkLessonsPanel staff={false} />}
      </TabPanel>
    </div>
  );
}
