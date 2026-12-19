// A64 ENR — Enrolment Operations desks. Replaces the generated pages enrolment-ops and enrolment-ops-more.
// Real routes: every route of /enrolment-ops listed in the headers of RecordPanels, AccessPanels and SyncOpsPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AccessPolicyPanel,
  AskLateEnrolmentPanel,
  AuditAccessPanel,
  ExceptionsPanel,
  HoldsPanel,
  LateEnrolmentPanel,
  MyAccessPanel,
} from "./AccessPanels";
import { ClassListsPanel, EnrolmentRecordPanel } from "./RecordPanels";
import { ReconciliationPanel, SyncFailuresPanel } from "./SyncOpsPanels";

const TABS = [
  { id: "record", label: "One enrolment" },
  { id: "classes", label: "Class lists" },
  { id: "holds", label: "Access holds" },
  { id: "late", label: "Late enrolment" },
  { id: "exceptions", label: "Exceptions" },
  { id: "policy", label: "Access rules and log" },
  { id: "audit", label: "Auditor access" },
  { id: "sync", label: "Failed syncs" },
  { id: "recon", label: "Reconciliation" },
];

export function EnrolmentOpsDesk({ canEdit }: { canEdit: boolean }) {
  const [tab, setTab] = usePersistedTab("a64-enr-desk", "record");
  const tabs = canEdit
    ? TABS
    : TABS.filter((t) => ["classes", "policy", "audit", "recon", "sync"].includes(t.id));
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Enrolment operations"
        intro="Look after every enrolment: its status and dates, access holds, late enrolment, exceptions, class lists and the checks that keep other systems in step."
      />
      <Tabs tabs={tabs} value={active} onChange={setTab} label="Enrolment sections" />
      <TabPanel id={active}>
        {active === "record" && <EnrolmentRecordPanel />}
        {active === "classes" && <ClassListsPanel />}
        {active === "holds" && <HoldsPanel />}
        {active === "late" && <LateEnrolmentPanel />}
        {active === "exceptions" && <ExceptionsPanel />}
        {active === "policy" && <AccessPolicyPanel canEdit={canEdit} />}
        {active === "audit" && <AuditAccessPanel canGrant={canEdit} />}
        {active === "sync" && <SyncFailuresPanel />}
        {active === "recon" && <ReconciliationPanel />}
      </TabPanel>
    </div>
  );
}

export const EnrolmentOfficeDesk = () => <EnrolmentOpsDesk canEdit />;
export const EnrolmentReadDesk = () => <EnrolmentOpsDesk canEdit={false} />;

const LEARNER_TABS = [
  { id: "access", label: "Why can’t I open a course?" },
  { id: "late", label: "Ask to enrol late" },
];

export function EnrolmentLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a64-enr-learner", "access");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My enrolment"
        intro="Find out why a course is closed to you, or ask the registrar to enrol you after the deadline."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="My enrolment sections" />
      <TabPanel id={tab}>
        {tab === "access" && <MyAccessPanel />}
        {tab === "late" && <AskLateEnrolmentPanel />}
      </TabPanel>
    </div>
  );
}
