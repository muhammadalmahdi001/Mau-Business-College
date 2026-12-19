// A65 EXD — exam day, quiz comfort and support-ticket desks.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  CandidateSetsPanel,
  MyTimetablePanel,
  QuizComfortPanel,
  StaffTimetablePanel,
} from "./ExdPanels";
import { MyReferralsPanel, TicketActionsPanel } from "./ExdSupport";

export function MyExamDayDesk() {
  const [tab, setTab] = usePersistedTab("a65-exd-stu", "time");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My exam day"
        intro="When and where your exams are, whether you may sit them, and how quizzes should look for you."
      />
      <Tabs
        tabs={[
          { id: "time", label: "Timetable" },
          { id: "comfort", label: "Quiz comfort" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "time" && <MyTimetablePanel />}
        {tab === "comfort" && <QuizComfortPanel />}
      </TabPanel>
    </div>
  );
}
export function ExamDayOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a65-exd-off", "time");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Exam day"
        intro="The exam timetable, who is registered, and each candidate's question set."
      />
      <Tabs
        tabs={[
          { id: "time", label: "Timetable" },
          { id: "sets", label: "Candidates and sets" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "time" && <StaffTimetablePanel />}
        {tab === "sets" && <CandidateSetsPanel />}
      </TabPanel>
    </div>
  );
}
export function SupportActionsDesk() {
  const [tab, setTab] = usePersistedTab("a65-exd-sup", "tickets");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Support cases"
        intro="Escalate, reassign, reopen or refer a ticket, and answer referrals sent to you."
      />
      <Tabs
        tabs={[
          { id: "tickets", label: "Tickets" },
          { id: "refs", label: "Referred to me" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "tickets" && <TicketActionsPanel />}
        {tab === "refs" && <MyReferralsPanel />}
      </TabPanel>
    </div>
  );
}
export function ReferralsOnlyDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Referred to me"
        intro="Tickets that support staff have asked you to look at."
      />
      <MyReferralsPanel />
    </div>
  );
}
