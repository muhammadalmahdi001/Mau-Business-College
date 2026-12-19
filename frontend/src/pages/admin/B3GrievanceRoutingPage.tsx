// B3 — Grievance routing (admin).
import PortalShell from "../../components/portal/PortalShell";
import GrievanceRoutingScreen from "../../components/portal/b3hr/GrievanceRoutingScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3GrievanceRoutingPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <GrievanceRoutingScreen />
    </PortalShell>
  );
}
