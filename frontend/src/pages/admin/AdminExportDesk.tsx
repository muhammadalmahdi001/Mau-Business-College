// A60 DATA024-DATA033 — the export desk for staff: start an export, keep the one-time token, download the file, revoke it and see who tried to download it. Routes are under /registry-dex.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { ExportJobsPanel } from "../../components/portal/DataExchange";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExportDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Export desk"
        intro="Take data out of the platform safely: every export is logged, protected by a one-time token and removed after a short time."
      />
      <div className="mt-4">
        <PortalSection title="Exports">
          <ExportJobsPanel />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
