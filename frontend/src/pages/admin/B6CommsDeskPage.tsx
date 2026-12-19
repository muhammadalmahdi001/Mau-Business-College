// B6 — Alumni and employer messages (admin).
import PortalShell from "../../components/portal/PortalShell";
import CommsDeskScreen from "../../components/portal/b6msg/CommsDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6CommsDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CommsDeskScreen />
    </PortalShell>
  );
}
