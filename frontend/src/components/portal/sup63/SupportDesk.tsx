// A63 SUP — the student-support operations desk. Replaces the generated pages student-support-ops and student-support-ops-more.
// Real routes: every route under /registry-sup37 listed in the headers of the panel files in this folder.
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { FaqPanel, FeedbackPanel, GuidesPanel } from "./Content";
import { AnalyticsPanel, RetentionPanel } from "./Ops";
import {
  AppointmentsPanel,
  ChatPanel,
  DuplicatesPanel,
  PrivacySuggest,
  RoutingPanel,
  TicketRecordPanel,
} from "./Queue";

const TABS = [
  { id: "chats", label: "Live chats" },
  { id: "appointments", label: "Appointments" },
  { id: "duplicates", label: "Look-alike requests" },
  { id: "ticket", label: "One request's record" },
  { id: "routing", label: "Who gets what" },
  { id: "faq", label: "Questions and answers" },
  { id: "guides", label: "Guided fixes" },
  { id: "feedback", label: "Ratings" },
  { id: "privacy", label: "Privacy check" },
  { id: "retention", label: "Keeping attachments" },
  { id: "analytics", label: "Numbers" },
];

export default function SupportDesk() {
  const [tab, setTab] = usePersistedTab("a63-support-desk", "chats");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Student support operations"
        intro="Run the support service: answer chats, book appointments, route requests to the right team, keep the answers people find up to date and watch how well it is working."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Support sections" />
      <TabPanel id={tab}>
        {tab === "chats" && <ChatPanel />}
        {tab === "appointments" && <AppointmentsPanel />}
        {tab === "duplicates" && <DuplicatesPanel />}
        {tab === "ticket" && <TicketRecordPanel />}
        {tab === "routing" && <RoutingPanel />}
        {tab === "faq" && <FaqPanel />}
        {tab === "guides" && <GuidesPanel />}
        {tab === "feedback" && <FeedbackPanel />}
        {tab === "privacy" && <PrivacySuggest />}
        {tab === "retention" && <RetentionPanel />}
        {tab === "analytics" && <AnalyticsPanel />}
      </TabPanel>
    </div>
  );
}
