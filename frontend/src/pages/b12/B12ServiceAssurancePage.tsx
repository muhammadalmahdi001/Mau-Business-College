// B12 — B12ServiceAssurancePage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b12/ServiceAssuranceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "../admin/adminLinks";

export default function B12ServiceAssurancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
