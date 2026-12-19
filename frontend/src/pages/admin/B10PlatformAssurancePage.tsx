// B10 — B10PlatformAssurancePage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/PlatformAssuranceScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B10PlatformAssurancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
