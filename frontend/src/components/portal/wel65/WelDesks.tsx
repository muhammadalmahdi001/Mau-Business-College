// A65 WEL — Student support desks. Routes are listed in the headers of WelStudent and WelStaff.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  BarriersPanel,
  CataloguePanel,
  DifficultyPanel,
  GuidesPanel,
  MyRemindersAndRatingsPanel,
  SelfHelpPanel,
  SupportChatPanel,
} from "./WelStudent";
import {
  ConfidentialityPanel,
  EscalationPanel,
  LearnerMessagesPanel,
  OutcomeReviewPanel,
  PublishResourcePanel,
  SupportInsightPanel,
  SupportQueuesPanel,
  SupportRemindersPanel,
} from "./WelStaff";

export function StudentSupportDesk() {
  const [tab, setTab] = usePersistedTab("a65-wel-student", "help");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Help and support"
        intro="Ask for help early, find study guides, talk privately to the support team and tell us how we did."
      />
      <Tabs
        tabs={[
          { id: "help", label: "I am struggling" },
          { id: "barrier", label: "Something is in the way" },
          { id: "self", label: "Study help" },
          { id: "guides", label: "Guides" },
          { id: "cat", label: "Support services" },
          { id: "chat", label: "Private messages" },
          { id: "rem", label: "Reminders and ratings" },
        ]}
        value={tab}
        onChange={setTab}
        label="Support sections"
      />
      <TabPanel id={tab}>
        {tab === "help" && <DifficultyPanel />}
        {tab === "barrier" && <BarriersPanel />}
        {tab === "self" && <SelfHelpPanel />}
        {tab === "guides" && <GuidesPanel />}
        {tab === "cat" && <CataloguePanel />}
        {tab === "chat" && <SupportChatPanel />}
        {tab === "rem" && <MyRemindersAndRatingsPanel />}
      </TabPanel>
    </div>
  );
}

export function SupportTeamDesk() {
  const [tab, setTab] = usePersistedTab("a65-wel-staff", "queue");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Learner support"
        intro="Answer difficulties and barriers, message learners privately, escalate, review outcomes and publish help."
      />
      <Tabs
        tabs={[
          { id: "queue", label: "Queues" },
          { id: "msg", label: "Messages" },
          { id: "esc", label: "Escalation" },
          { id: "conf", label: "Confidentiality" },
          { id: "out", label: "Outcome reviews" },
          { id: "rem", label: "Reminders" },
          { id: "pub", label: "Publish help" },
          { id: "insight", label: "Insight and audit" },
        ]}
        value={tab}
        onChange={setTab}
        label="Support team sections"
      />
      <TabPanel id={tab}>
        {tab === "queue" && <SupportQueuesPanel />}
        {tab === "msg" && <LearnerMessagesPanel />}
        {tab === "esc" && <EscalationPanel />}
        {tab === "conf" && <ConfidentialityPanel />}
        {tab === "out" && <OutcomeReviewPanel />}
        {tab === "rem" && <SupportRemindersPanel />}
        {tab === "pub" && <PublishResourcePanel />}
        {tab === "insight" && <SupportInsightPanel />}
      </TabPanel>
    </div>
  );
}
