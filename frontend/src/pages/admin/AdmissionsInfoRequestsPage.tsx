// B2 — Information requests (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsInfoRequestsScreen from "../../components/portal/b2applicant/AdmissionsInfoRequestsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsInfoRequestsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsInfoRequestsScreen />
    </PortalShell>
  );
}
