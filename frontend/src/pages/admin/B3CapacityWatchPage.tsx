// B3 — Programme capacity (admin).
import PortalShell from "../../components/portal/PortalShell";
import CapacityWatchScreen from "../../components/portal/b3applicant/CapacityWatchScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3CapacityWatchPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CapacityWatchScreen />
    </PortalShell>
  );
}
