// A66 — Reports and failed runs (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ReportHubDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminReportHubDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ReportHubDesk66 />
    </PortalShell>
  );
}
