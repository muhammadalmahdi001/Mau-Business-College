// A63 AIT — the AI trust desks. Replace the generated pages ai-trust-ops and ai-trust-ops-more.
// Real routes: every route under /registry-aitrust45 listed in the headers of the panel files in this folder.
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AccessPanel, ConsentPanel, HistoryPanel, ReportsPanel } from "./Learner";
import {
  AdoptionPanel,
  CalibrationPanel,
  ConsentAdminPanel,
  InjectionPanel,
  QueuePanel,
  RetentionPanel,
} from "./Staff";
import { CitationPanel, ScorePanel } from "./Tools";

const ME = [
  { id: "consent", label: "What I agreed to" },
  { id: "history", label: "My conversations" },
  { id: "report", label: "Report a wrong answer" },
  { id: "access", label: "How it talks to me" },
];

export function MyAiDesk() {
  const [tab, setTab] = usePersistedTab("a63-ai-me", "consent");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My AI helpers"
        intro="You are in charge: choose which helpers may work for you, what they remember, and how they speak to you. Tell us when one gets it wrong."
      />
      <Tabs tabs={ME} value={tab} onChange={setTab} label="My AI sections" />
      <TabPanel id={tab}>
        {tab === "consent" && <ConsentPanel />}
        {tab === "history" && <HistoryPanel />}
        {tab === "report" && <ReportsPanel />}
        {tab === "access" && <AccessPanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER = [
  { id: "check", label: "Check an answer" },
  { id: "sources", label: "Show sources" },
  { id: "report", label: "Report a wrong answer" },
  { id: "consent", label: "What I agreed to" },
  { id: "history", label: "My conversations" },
  { id: "access", label: "How it talks to me" },
];

export function TrainerAiDesk() {
  const [tab, setTab] = usePersistedTab("a63-ai-trainer", "check");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Trusting the AI"
        intro="Check that an AI answer is backed by your course material before you share it, and manage what the AI keeps about you."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="AI trust sections for trainers" />
      <TabPanel id={tab}>
        {tab === "check" && <ScorePanel />}
        {tab === "sources" && <CitationPanel />}
        {tab === "report" && <ReportsPanel />}
        {tab === "consent" && <ConsentPanel />}
        {tab === "history" && <HistoryPanel />}
        {tab === "access" && <AccessPanel />}
      </TabPanel>
    </div>
  );
}

const STAFF = [
  { id: "queue", label: "Wrong-answer reports" },
  { id: "injection", label: "Tricks and traps" },
  { id: "calibration", label: "How sure it is" },
  { id: "consent", label: "Agreement" },
  { id: "retention", label: "Keeping and deleting" },
  { id: "adoption", label: "Accessibility use" },
  { id: "check", label: "Check an answer" },
  { id: "sources", label: "Show sources" },
];

export function StaffAiDesk() {
  const [tab, setTab] = usePersistedTab("a63-ai-staff", "queue");
  return (
    <div className="space-y-4">
      <PageHeader
        title="AI trust and safety"
        intro="Decide reports of wrong answers, watch for attempts to trick the AI, see whether it is right when it is sure, and control what it keeps."
      />
      <Tabs tabs={STAFF} value={tab} onChange={setTab} label="AI trust sections" />
      <TabPanel id={tab}>
        {tab === "queue" && <QueuePanel />}
        {tab === "injection" && <InjectionPanel />}
        {tab === "calibration" && <CalibrationPanel />}
        {tab === "consent" && <ConsentAdminPanel />}
        {tab === "retention" && <RetentionPanel />}
        {tab === "adoption" && <AdoptionPanel />}
        {tab === "check" && <ScorePanel />}
        {tab === "sources" && <CitationPanel />}
      </TabPanel>
    </div>
  );
}
