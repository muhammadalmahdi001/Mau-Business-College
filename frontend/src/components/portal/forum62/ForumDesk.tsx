// A62 COL — the discussion and collaboration desks. One screen for learners ("learn") and one for trainers and administrators ("teach").
// Replaces the generated page col44-more. Real routes: every route under /registry-col44 (see the headers of the panel files in this folder).
import { useState } from "react";
import {
  AcknowledgementPanel,
  GradebookPanel,
  ModeratePanel,
  ParticipationPanel,
  ReportsPanel,
} from "./ModerationPanels";
import { TabPanel, Tabs } from "../ui51";
import { Banner, PageHeader } from "../ui57";
import { Select } from "../ui60";
import { useCourseList } from "../ui61";
import { usePersistedTab } from "../authoring/tabs";
import {
  BrainstormPanel,
  BrainstormStartPanel,
  ArchivedGroupsPanel,
  GroupManagePanel,
  GroupSetupPanel,
  StudyGroupsPanel,
} from "./GroupPanels";
import { GradingPanel, PeerRubricsPanel, RubricPanel, TeamActivitiesPanel } from "./GradingPanels";
import {
  GroupWorkPanel,
  HarassmentPanel,
  InteractionsPanel,
  MyGradePanel,
  MyReportsPanel,
  PeerFeedbackPanel,
} from "./LearnerPanels";
import { EscalationPanel, HarassmentStaffPanel } from "./SafetyPanels";
import { useGroups, useTopics } from "./scope";
import {
  AccessPanel,
  AnonymityPanel,
  ExportPanel,
  GuidelinesPanel,
  PromptsPanel,
  RetentionPanel,
} from "./TeachPanels";
import { SearchPanel, SubscriptionsPanel, ThreadPanel } from "./ThreadPanels";

const LEARN_TABS = [
  { id: "thread", label: "Discussion" },
  { id: "grade", label: "My grade" },
  { id: "follow", label: "Notifications" },
  { id: "search", label: "Search" },
  { id: "peer", label: "Peer feedback" },
  { id: "groupwork", label: "Group work" },
  { id: "study", label: "Study partners" },
  { id: "mine", label: "My taking part" },
  { id: "reports", label: "My reports" },
  { id: "safety", label: "Report abuse" },
];

const TEACH_TABS = [
  { id: "thread", label: "Read and post" },
  { id: "prompts", label: "Prompts" },
  { id: "marking", label: "Marking" },
  { id: "rubric", label: "Rubric" },
  { id: "peer", label: "Peer reviews" },
  { id: "teams", label: "Team activities" },
  { id: "groups", label: "Make groups" },
  { id: "group", label: "One group" },
  { id: "ideas", label: "Brainstorm" },
  { id: "archive", label: "Archived groups" },
  { id: "access", label: "Who can enter" },
  { id: "anon", label: "Anonymity" },
  { id: "keep", label: "Keeping posts" },
  { id: "rules", label: "Guidelines" },
  { id: "reports", label: "Reports in this course" },
  { id: "moderate", label: "Moderate" },
  { id: "queue", label: "Escalated reports" },
  { id: "gradebook", label: "Discussion marks" },
  { id: "part", label: "Taking part" },
  { id: "acks", label: "Guidelines accepted" },
  { id: "cases", label: "Harassment cases" },
  { id: "follow", label: "Notifications" },
  { id: "search", label: "Search" },
  { id: "export", label: "Download" },
];

const TOPIC_TABS = new Set([
  "thread",
  "marking",
  "rubric",
  "access",
  "anon",
  "keep",
  "follow",
  "grade",
]);
const COURSE_TABS = new Set([
  "reports",
  "moderate",
  "gradebook",
  "part",
  "acks",
  "prompts",
  "peer",
  "teams",
  "groups",
  "archive",
  "rules",
  "search",
  "export",
  "mine",
  "safety",
  "study",
  "groupwork",
  "ideas",
  "group",
]);

function Wrapper({ kind, admin }: { kind: "learn" | "teach"; admin: boolean }) {
  const [tab, setTab] = usePersistedTab(`a62-forum-${kind}`, "thread");
  const [courseId, setCourse] = useState("");
  const [topicId, setTopic] = useState("");
  const [groupId, setGroup] = useState("");
  const courses = useCourseList();
  const { topics, busy: tb } = useTopics(courseId);
  const { groups } = useGroups(courseId);
  const topic = topics.find((t) => t.id === topicId);
  const group = groups.find((g) => g.id === groupId);
  const tabs = kind === "learn" ? LEARN_TABS : TEACH_TABS;
  const needTopic = TOPIC_TABS.has(tab) && !(tab === "grade" && kind === "teach");
  const needCourse = needTopic || COURSE_TABS.has(tab) || ["peer", "groupwork"].includes(tab);
  const standalone =
    ["queue", "cases", "groupwork"].includes(tab) || (kind === "learn" && tab === "reports");
  return (
    <div className="space-y-4">
      <PageHeader
        title={
          kind === "learn" ? "Discussions and group work" : "Discussions, groups and moderation"
        }
        intro={
          kind === "learn"
            ? "Read and join your course discussions, see your marks, give peer feedback, send group work and report anything that is not right."
            : "Set prompts, mark contributions, build groups, look after the safety of every discussion and handle reports."
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Select
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourse(v);
            setTopic("");
            setGroup("");
          }}
          options={courses.options}
          none={courses.busy ? "Loading courses…" : "Choose a course"}
        />
        <Select
          label="Topic"
          value={topicId}
          onChange={setTopic}
          options={topics.map((t) => ({
            id: t.id,
            label: `${t.title}${t.locked ? " (locked)" : ""}`,
          }))}
          none={
            !courseId
              ? "Choose a course first"
              : tb
                ? "Loading…"
                : topics.length
                  ? "Choose a topic"
                  : "No topics yet"
          }
          disabled={!courseId}
        />
        {(tab === "group" || tab === "ideas") && (
          <Select
            label="Group"
            value={groupId}
            onChange={setGroup}
            options={groups.map((g) => ({ id: g.id, label: g.name }))}
            none={groups.length ? "Choose a group" : "No groups yet"}
            disabled={!courseId}
          />
        )}
      </div>
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Discussion sections" />
      <TabPanel id={tab}>
        {!standalone && needCourse && !courseId && (
          <Banner tone="neutral">Choose a course above to use this section.</Banner>
        )}
        {!standalone && needTopic && courseId && !topic && (
          <Banner tone="neutral">Choose a topic above to use this section.</Banner>
        )}
        {tab === "thread" && topic && (
          <ThreadPanel key={topic.id} topicId={topic.id} locked={topic.locked} />
        )}
        {tab === "grade" && kind === "learn" && topic && <MyGradePanel topicId={topic.id} />}
        {tab === "follow" && topic && <SubscriptionsPanel topicId={topic.id} />}
        {tab === "search" && courseId && <SearchPanel courseId={courseId} />}
        {tab === "peer" &&
          courseId &&
          (kind === "learn" ? (
            <PeerFeedbackPanel courseId={courseId} />
          ) : (
            <PeerRubricsPanel courseId={courseId} />
          ))}
        {tab === "groupwork" && <GroupWorkPanel />}
        {tab === "study" && courseId && <StudyGroupsPanel courseId={courseId} />}
        {tab === "mine" && courseId && <InteractionsPanel courseId={courseId} />}
        {tab === "reports" &&
          (kind === "learn" ? (
            <MyReportsPanel />
          ) : (
            courseId && <ReportsPanel courseId={courseId} />
          ))}
        {tab === "moderate" && courseId && <ModeratePanel courseId={courseId} />}
        {tab === "gradebook" && courseId && <GradebookPanel courseId={courseId} />}
        {tab === "part" && courseId && <ParticipationPanel courseId={courseId} />}
        {tab === "acks" && courseId && <AcknowledgementPanel courseId={courseId} admin={admin} />}
        {tab === "safety" && <HarassmentPanel courseId={courseId} />}
        {tab === "prompts" && courseId && <PromptsPanel courseId={courseId} />}
        {tab === "marking" && topic && <GradingPanel topicId={topic.id} />}
        {tab === "rubric" && topic && <RubricPanel topicId={topic.id} />}
        {tab === "teams" && courseId && <TeamActivitiesPanel courseId={courseId} />}
        {tab === "groups" && courseId && <GroupSetupPanel courseId={courseId} />}
        {tab === "group" &&
          courseId &&
          (group ? (
            <GroupManagePanel key={group.id} g={group} courseId={courseId} />
          ) : (
            <Banner tone="neutral">Choose a group above.</Banner>
          ))}
        {tab === "ideas" && courseId && (
          <>
            <BrainstormStartPanel courseId={courseId} />
            {group ? (
              <BrainstormPanel key={group.id} g={group} />
            ) : (
              <Banner tone="neutral">Choose a group above to see its board.</Banner>
            )}
          </>
        )}
        {tab === "archive" && courseId && <ArchivedGroupsPanel courseId={courseId} admin={admin} />}
        {tab === "access" && topic && <AccessPanel topicId={topic.id} />}
        {tab === "anon" && topic && <AnonymityPanel topicId={topic.id} />}
        {tab === "keep" && topic && courseId && (
          <RetentionPanel topicId={topic.id} courseId={courseId} />
        )}
        {tab === "rules" && courseId && <GuidelinesPanel courseId={courseId} admin={admin} />}
        {tab === "queue" && <EscalationPanel admin={admin} />}
        {tab === "cases" && <HarassmentStaffPanel />}
        {tab === "export" && courseId && <ExportPanel courseId={courseId} />}
      </TabPanel>
    </div>
  );
}

export const LearnerForumDesk = () => <Wrapper kind="learn" admin={false} />;
export const TeacherForumDesk = ({ admin }: { admin: boolean }) => (
  <Wrapper kind="teach" admin={admin} />
);
