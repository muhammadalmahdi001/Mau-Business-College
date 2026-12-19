// A60 EXTN001-EXTN020 — the extensions desk: extensions and their life cycle, outside connections, and the audit trail. Routes are under /registry-extn44.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import ExtensionsPanel from "../../components/portal/ext/ExtensionsPanel";
import IntegrationsPanel from "../../components/portal/ext/IntegrationsPanel";
import AuditPanel from "../../components/portal/ext/AuditPanel";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const TABS = [
  { id: "ext", label: "Extensions" },
  { id: "int", label: "Outside connections" },
  { id: "audit", label: "Audit trail" },
];

export default function AdminExtensionsDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.extensions-desk.tab", "ext");
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Extensions desk"
        intro="Add features to the platform safely: review what an extension asks to do, approve and install it, set it up, connect outside services and see everything that was done."
      />
      <div className="mt-4">
        <PortalSection title="Extensions">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Extensions desk sections" />
          <TabPanel id={tab}>
            {tab === "ext" && <ExtensionsPanel />}
            {tab === "int" && <IntegrationsPanel />}
            {tab === "audit" && <AuditPanel />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
