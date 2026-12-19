// A65 CNT — Content desks. Routes are listed in the header of CntPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ContentLibraryPanel,
  GroupChatPanel,
  LearnerCompletionPanel,
  LessonReviewPanel,
  QuickAssignmentPanel,
  QuickHandInPanel,
} from "./CntPanels";

export function TrainerContentDesk() {
  const [tab, setTab] = usePersistedTab("a65-cnt-trainer", "assign");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Course workbench"
        intro="Set a quick assignment, check how far a learner has got and browse the content library."
      />
      <Tabs
        tabs={[
          { id: "assign", label: "Quick assignment" },
          { id: "comp", label: "Learner progress" },
          { id: "lib", label: "Content library" },
        ]}
        value={tab}
        onChange={setTab}
        label="Workbench sections"
      />
      <TabPanel id={tab}>
        {tab === "assign" ? (
          <QuickAssignmentPanel />
        ) : tab === "comp" ? (
          <LearnerCompletionPanel />
        ) : (
          <ContentLibraryPanel />
        )}
      </TabPanel>
    </div>
  );
}
export function ContentReviewAdminDesk() {
  const [tab, setTab] = usePersistedTab("a65-cnt-admin", "review");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Content review"
        intro="Approve or refuse lesson changes and browse everything published."
      />
      <Tabs
        tabs={[
          { id: "review", label: "Waiting for review" },
          { id: "lib", label: "Content library" },
          { id: "comp", label: "Learner progress" },
        ]}
        value={tab}
        onChange={setTab}
        label="Review sections"
      />
      <TabPanel id={tab}>
        {tab === "review" ? (
          <LessonReviewPanel />
        ) : tab === "lib" ? (
          <ContentLibraryPanel />
        ) : (
          <LearnerCompletionPanel />
        )}
      </TabPanel>
    </div>
  );
}
export function StudentCourseworkDesk() {
  const [tab, setTab] = usePersistedTab("a65-cnt-student", "hand");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My coursework"
        intro="Hand in work, search lessons and chat with your study group."
      />
      <Tabs
        tabs={[
          { id: "hand", label: "Hand in" },
          { id: "lib", label: "Find a lesson" },
          { id: "group", label: "Study groups" },
        ]}
        value={tab}
        onChange={setTab}
        label="Coursework sections"
      />
      <TabPanel id={tab}>
        {tab === "hand" ? (
          <QuickHandInPanel />
        ) : tab === "lib" ? (
          <ContentLibraryPanel />
        ) : (
          <GroupChatPanel />
        )}
      </TabPanel>
    </div>
  );
}
