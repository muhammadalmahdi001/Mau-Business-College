// B3 — HR reports (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrReportsScreen from "../../components/portal/b3hr/HrReportsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3HrReportsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrReportsScreen />
    </PortalShell>
  );
}
