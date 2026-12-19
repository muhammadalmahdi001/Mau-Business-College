// A65 TRN — Trainer practice desk, trainer oversight desk. Routes are listed in the headers of TrnClass, TrnPractice and TrnOffice.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  BulkMarkPanel,
  GradeChangePanel,
  GuideTemplatesPanel,
  MyClassesPanel,
  ReferralsPanel,
} from "./TrnClass";
import {
  BackupsPanel,
  EvaluationPanel,
  ForumModerationPanel,
  OfficeHoursPanel,
  ResourcesPanel,
  TeachingReflectionsPanel,
  TeamBoardPanel,
} from "./TrnPractice";
import {
  GradeChangeQueuePanel,
  ReferralQueuePanel,
  SensitiveRecordsPanel,
  TrainerPermissionsPanel,
  WorkloadOversightPanel,
} from "./TrnOffice";

export function TrainerPracticeDesk() {
  const [tab, setTab] = usePersistedTab("a65-trn", "classes");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My teaching"
        intro="Classes and timetable, marking tools, learner referrals, office hours, course team and shared resources."
      />
      <Tabs
        tabs={[
          { id: "classes", label: "Classes and timetable" },
          { id: "change", label: "Grade changes" },
          { id: "bulk", label: "Mark many at once" },
          { id: "guides", label: "Marking guides" },
          { id: "refer", label: "Refer a learner" },
          { id: "hours", label: "Office hours" },
          { id: "team", label: "Team and cover" },
          { id: "res", label: "Shared resources" },
          { id: "forum", label: "Forum moderation" },
          { id: "eval", label: "Course feedback" },
          { id: "back", label: "Backups" },
          { id: "refl", label: "My reflections" },
        ]}
        value={tab}
        onChange={setTab}
        label="Teaching sections"
      />
      <TabPanel id={tab}>
        {tab === "classes" && <MyClassesPanel />}
        {tab === "change" && <GradeChangePanel />}
        {tab === "bulk" && <BulkMarkPanel />}
        {tab === "guides" && <GuideTemplatesPanel />}
        {tab === "refer" && <ReferralsPanel />}
        {tab === "hours" && <OfficeHoursPanel />}
        {tab === "team" && <TeamBoardPanel />}
        {tab === "res" && <ResourcesPanel />}
        {tab === "forum" && <ForumModerationPanel />}
        {tab === "eval" && <EvaluationPanel />}
        {tab === "back" && <BackupsPanel />}
        {tab === "refl" && <TeachingReflectionsPanel />}
      </TabPanel>
    </div>
  );
}

export function TrainerOversightDesk() {
  const [tab, setTab] = usePersistedTab("a65-trn-office", "queue");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Trainer oversight"
        intro="Decide grade changes, handle referrals, control sensitive records and exam permissions, and compare workload."
      />
      <Tabs
        tabs={[
          { id: "queue", label: "Grade changes" },
          { id: "refer", label: "Referrals" },
          { id: "sens", label: "Sensitive records" },
          { id: "perm", label: "Permissions" },
          { id: "load", label: "Workload and feedback" },
        ]}
        value={tab}
        onChange={setTab}
        label="Oversight sections"
      />
      <TabPanel id={tab}>
        {tab === "queue" && <GradeChangeQueuePanel />}
        {tab === "refer" && <ReferralQueuePanel />}
        {tab === "sens" && <SensitiveRecordsPanel />}
        {tab === "perm" && <TrainerPermissionsPanel />}
        {tab === "load" && <WorkloadOversightPanel />}
      </TabPanel>
    </div>
  );
}
