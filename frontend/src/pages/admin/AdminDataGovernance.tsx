// A60 GOV001-GOV034 — the data governance desk: assets and owners, quality rules, lineage, archiving, holds, disposal, export and sharing approvals, processors, reconciliation, the dictionary and the audit trail. Routes are under /registry-gov38.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import GovAssets from "../../components/portal/governance/GovAssets";
import GovLifecycle from "../../components/portal/governance/GovLifecycle";
import GovOversight from "../../components/portal/governance/GovOversight";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const TABS = [
  { id: "assets", label: "Assets and quality" },
  { id: "life", label: "Record life cycle" },
  { id: "watch", label: "Oversight" },
];

export default function AdminDataGovernance() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.data-governance.tab", "assets");
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Data governance"
        intro="Know what data the college holds, who answers for it, how good it is, how long it is kept and who it is shared with."
      />
      <div className="mt-4">
        <PortalSection title="Governance">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Data governance sections" />
          <TabPanel id={tab}>
            {tab === "assets" && <GovAssets />}
            {tab === "life" && <GovLifecycle />}
            {tab === "watch" && <GovOversight />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
