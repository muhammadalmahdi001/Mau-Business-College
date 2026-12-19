// A66 — Data export jobs (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ExportJobsAdminDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExportJobsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExportJobsAdminDesk66 />
    </PortalShell>
  );
}
