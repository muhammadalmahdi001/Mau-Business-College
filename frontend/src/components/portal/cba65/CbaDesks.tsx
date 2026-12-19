// A65 CBA — Practical Assessment Office: replaces the generated competency-assessment pages. Routes are listed in the header of CbaOffice.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AuditExportsPanel,
  AuthorisationsPanel,
  EvidenceCasePanel,
  HoldsPanel,
  ModerationSamplePanel,
  PracticalSessionsPanel,
  RetentionPanel,
} from "./CbaOffice";

const ADMIN = [
  { id: "auth", label: "Who may assess" },
  { id: "case", label: "Evidence cases" },
  { id: "holds", label: "Holds" },
  { id: "mod", label: "Moderation" },
  { id: "prac", label: "Practical sessions" },
  { id: "keep", label: "How long we keep evidence" },
  { id: "exports", label: "Audit exports" },
];
export function PracticalOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a65-cba-admin", "auth");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Practical assessment office"
        intro="Control who may judge competence, review evidence independently, run practical sessions and keep evidence for the right time."
      />
      <Tabs tabs={ADMIN} value={tab} onChange={setTab} label="Practical assessment sections" />
      <TabPanel id={tab}>
        {tab === "auth" && <AuthorisationsPanel />}
        {tab === "case" && <EvidenceCasePanel canHold />}
        {tab === "holds" && <HoldsPanel />}
        {tab === "mod" && <ModerationSamplePanel />}
        {tab === "prac" && <PracticalSessionsPanel />}
        {tab === "keep" && <RetentionPanel />}
        {tab === "exports" && <AuditExportsPanel canDecide />}
      </TabPanel>
    </div>
  );
}
const TRAINER = [
  { id: "case", label: "Evidence cases" },
  { id: "prac", label: "Practical sessions" },
  { id: "mod", label: "Moderation" },
  { id: "exports", label: "Audit exports" },
];
export function PracticalTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-cba-trainer", "case");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Practical assessment"
        intro="Give a second opinion on evidence, run your practical sessions and report incidents."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="Practical assessment sections" />
      <TabPanel id={tab}>
        {tab === "case" && <EvidenceCasePanel canHold={false} />}
        {tab === "prac" && <PracticalSessionsPanel />}
        {tab === "mod" && <ModerationSamplePanel />}
        {tab === "exports" && <AuditExportsPanel canDecide={false} />}
      </TabPanel>
    </div>
  );
}
