// A65 QBK — Question Bank and Exam Desk: replaces the generated pages exams and exams-more. Routes are listed in the headers of QbkBank, QbkExam and QbkMarking.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { BankPanel, CalibrationPanel, PaperBuilderPanel } from "./QbkBank";
import {
  AdmitCardsPanel,
  DistributionPanel,
  IncidentsPanel,
  SettingsPanel,
  SittingPanel,
} from "./QbkExam";
import {
  CorrectionPanel,
  DoubleMarkPanel,
  ExternalExaminerPanel,
  SitExamPanel,
} from "./QbkMarking";

const ADMIN = [
  { id: "bank", label: "Question bank" },
  { id: "calibration", label: "Question quality" },
  { id: "paper", label: "Draw a paper" },
  { id: "balance", label: "Paper balance" },
  { id: "settings", label: "Assessment settings" },
  { id: "cards", label: "Admit cards" },
  { id: "sitting", label: "Who is sitting" },
  { id: "incidents", label: "Incidents" },
  { id: "marks", label: "Double marking" },
  { id: "fix", label: "Corrections" },
  { id: "external", label: "External examiner" },
];
export function QuestionBankAdminDesk() {
  const [tab, setTab] = usePersistedTab("a65-qbk-admin", "bank");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Question bank and exams"
        intro="Keep the bank healthy, draw balanced papers, run exam day and settle marks and corrections."
      />
      <Tabs tabs={ADMIN} value={tab} onChange={setTab} label="Question bank sections" />
      <TabPanel id={tab}>
        {tab === "bank" && <BankPanel canApprove />}
        {tab === "calibration" && <CalibrationPanel />}
        {tab === "paper" && <PaperBuilderPanel />}
        {tab === "balance" && <DistributionPanel />}
        {tab === "settings" && <SettingsPanel />}
        {tab === "cards" && <AdmitCardsPanel />}
        {tab === "sitting" && <SittingPanel />}
        {tab === "incidents" && <IncidentsPanel canDecide />}
        {tab === "marks" && <DoubleMarkPanel />}
        {tab === "fix" && <CorrectionPanel canApplyDirectly />}
        {tab === "external" && <ExternalExaminerPanel />}
      </TabPanel>
    </div>
  );
}
const TRAINER = [
  { id: "bank", label: "My question bank" },
  { id: "calibration", label: "Question quality" },
  { id: "balance", label: "Paper balance" },
  { id: "settings", label: "Assessment settings" },
  { id: "sitting", label: "Who is sitting" },
  { id: "incidents", label: "Report an incident" },
  { id: "marks", label: "Double marking" },
  { id: "fix", label: "Ask for a correction" },
];
export function QuestionBankTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-qbk-trainer", "bank");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Question bank and exams"
        intro="Look after your questions, check how a paper is balanced, watch a sitting and mark with a second marker."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="Question bank sections" />
      <TabPanel id={tab}>
        {tab === "bank" && <BankPanel canApprove={false} />}
        {tab === "calibration" && <CalibrationPanel />}
        {tab === "balance" && <DistributionPanel />}
        {tab === "settings" && <SettingsPanel />}
        {tab === "sitting" && <SittingPanel />}
        {tab === "incidents" && <IncidentsPanel canDecide={false} />}
        {tab === "marks" && <DoubleMarkPanel />}
        {tab === "fix" && <CorrectionPanel canApplyDirectly={false} />}
      </TabPanel>
    </div>
  );
}
export function SitExamLearnerDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Sit an assessment"
        intro="Start an exam or quiz that is open to you, answer, hand in and end your sitting."
      />
      <SitExamPanel />
    </div>
  );
}
