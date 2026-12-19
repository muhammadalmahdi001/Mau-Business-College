// A64 EXM — Examination Operations desks. Replaces the generated pages exam-ops and exam-ops-more.
// Real routes: every route of /exam-ops listed in the headers of IncidentPanels and ControlPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  BankGrantsPanel,
  ExamLogsPanel,
  PrintExportPanel,
  RetentionSecurityPanel,
  ResultHoldsPanel,
} from "./ControlPanels";
import { ExamRulesPanel, ExtraTimePanel, IncidentsPanel, PaperAccessPanel } from "./IncidentPanels";

const OFFICE_TABS = [
  { id: "incidents", label: "Incidents" },
  { id: "time", label: "Extra time" },
  { id: "paper", label: "Paper access" },
  { id: "holds", label: "Withheld results" },
  { id: "exports", label: "Printing and export" },
  { id: "bank", label: "Question-bank access" },
  { id: "logs", label: "Who opened what" },
  { id: "rules", label: "Exam rules" },
  { id: "retention", label: "Records and security" },
];

export function ExamOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a64-exm-office", "incidents");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Examination operations"
        intro="Run exams safely: record and investigate incidents, grant extra time, control who sees a paper, hold results when needed and keep a trail of everything."
      />
      <Tabs tabs={OFFICE_TABS} value={tab} onChange={setTab} label="Examination sections" />
      <TabPanel id={tab}>
        {tab === "incidents" && <IncidentsPanel office />}
        {tab === "time" && <ExtraTimePanel office />}
        {tab === "paper" && <PaperAccessPanel />}
        {tab === "holds" && <ResultHoldsPanel />}
        {tab === "exports" && <PrintExportPanel office />}
        {tab === "bank" && <BankGrantsPanel />}
        {tab === "logs" && <ExamLogsPanel />}
        {tab === "rules" && <ExamRulesPanel canEdit />}
        {tab === "retention" && <RetentionSecurityPanel canRun />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "incidents", label: "Report an incident" },
  { id: "time", label: "Ask for extra time" },
  { id: "exports", label: "Print or export a paper" },
  { id: "paper", label: "Paper access" },
];

export function ExamTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a64-exm-trainer", "incidents");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Exam day tools"
        intro="Report anything that goes wrong in an exam, ask for extra time for a learner, and ask to print a paper."
      />
      <Tabs tabs={TRAINER_TABS} value={tab} onChange={setTab} label="Exam day sections" />
      <TabPanel id={tab}>
        {tab === "incidents" && <IncidentsPanel office={false} />}
        {tab === "time" && <ExtraTimePanel office={false} />}
        {tab === "exports" && <PrintExportPanel office={false} />}
        {tab === "paper" && <PaperAccessPanel />}
      </TabPanel>
    </div>
  );
}
