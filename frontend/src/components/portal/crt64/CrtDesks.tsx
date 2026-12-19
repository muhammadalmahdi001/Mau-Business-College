// A64 CRT — Certificates, Badges and Achievements desks. Replaces the generated pages certificate-ops and certificate-ops-more.
// Real routes: every route of /certificate-ops listed in the header of CertPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  BadgeEvidencePanel,
  BadgesPanel,
  IssuingPanel,
  MyCertificatesPanel,
  QualifyPanel,
  TemplatesPanel,
  TrailPanel,
} from "./CertPanels";

const OFFICE_TABS = [
  { id: "templates", label: "Wording" },
  { id: "qualify", label: "Who qualifies" },
  { id: "issuing", label: "Issuing" },
  { id: "trail", label: "History and export" },
  { id: "badges", label: "Badge criteria" },
  { id: "evidence", label: "Badge evidence" },
];

export function CertificateOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a64-crt-office", "templates");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Certificates and badges"
        intro="Set the wording of certificates, decide who qualifies, control who may issue them, keep a complete history, and define how badges are earned."
      />
      <Tabs tabs={OFFICE_TABS} value={tab} onChange={setTab} label="Certificate sections" />
      <TabPanel id={tab}>
        {tab === "templates" && <TemplatesPanel />}
        {tab === "qualify" && <QualifyPanel canEdit />}
        {tab === "issuing" && <IssuingPanel canEdit />}
        {tab === "trail" && <TrailPanel />}
        {tab === "badges" && <BadgesPanel canEdit />}
        {tab === "evidence" && <BadgeEvidencePanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "qualify", label: "Who qualifies" },
  { id: "badges", label: "Badge criteria" },
  { id: "evidence", label: "Badge evidence" },
];

export function CertificateTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a64-crt-trainer", "qualify");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Certificates and badges"
        intro="See whether a learner qualifies for a certificate and record the evidence behind the badges you award."
      />
      <Tabs tabs={TRAINER_TABS} value={tab} onChange={setTab} label="Certificate sections" />
      <TabPanel id={tab}>
        {tab === "qualify" && <QualifyPanel canEdit={false} />}
        {tab === "badges" && <BadgesPanel canEdit={false} />}
        {tab === "evidence" && <BadgeEvidencePanel />}
      </TabPanel>
    </div>
  );
}

export function CertificateLearnerDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My certificates"
        intro="Download your certificates and see what backs up your badges."
      />
      <MyCertificatesPanel />
    </div>
  );
}
