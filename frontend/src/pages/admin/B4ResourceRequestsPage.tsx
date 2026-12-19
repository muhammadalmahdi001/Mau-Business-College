// B4 — Programme resource requests (admin).
import PortalShell from "../../components/portal/PortalShell";
import ResourceRequestsScreen from "../../components/portal/b4hod/ResourceRequestsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B4ResourceRequestsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ResourceRequestsScreen />
    </PortalShell>
  );
}
