// A60 CMP025-CMP030 — decide competency reassessment requests and record the new level.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { ReassessmentQueue } from "../../components/portal/ReassessmentPanels";
import { StaffCurriculumDocs } from "../../components/portal/CurriculumDocs";
import ModerationPanels from "../../components/portal/ModerationPanels";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const TABS = [
  { id: "re", label: "Reassessment requests" },
  { id: "mod", label: "Moderation" },
  { id: "docs", label: "Curriculum documents" },
];

export default function TrainerReassessments() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.reassess.tab", "re");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Reassessment requests"
        intro="Decide reassessment requests, record new levels, and check that levels given to learners are fair."
      />
      <div className="mt-4">
        <PortalSection title="Competency checks">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reassessments and moderation" />
          <TabPanel id={tab}>
            {tab === "re" ? (
              <ReassessmentQueue />
            ) : tab === "mod" ? (
              <ModerationPanels />
            ) : (
              <StaffCurriculumDocs />
            )}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
