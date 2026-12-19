// A60 RPT001-RPT040 — the reports hub: run institutional reports for a period, and govern who may see them, how each is calculated, who looked and what failed. Routes are under /registry-rpt40.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import ReportRunner from "../../components/portal/reports/ReportRunner";
import ReportGovernance from "../../components/portal/reports/ReportGovernance";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const TABS = [
  { id: "run", label: "Run and download" },
  { id: "govern", label: "Access and calculation" },
];

export default function AdminReportsHub() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.reports-hub.tab", "run");
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Reports hub"
        intro="Run institutional reports for any period, see how each figure is worked out, and control who may view, export and e-mail them."
      />
      <div className="mt-4">
        <PortalSection title="Reports">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reports hub sections" />
          <TabPanel id={tab}>{tab === "run" ? <ReportRunner /> : <ReportGovernance />}</TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
