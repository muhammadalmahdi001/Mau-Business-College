// B6 — Data sharing and consent (admin).
import PortalShell from "../../components/portal/PortalShell";
import SharingDeskScreen from "../../components/portal/b6pref/SharingDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6SharingDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SharingDeskScreen />
    </PortalShell>
  );
}
