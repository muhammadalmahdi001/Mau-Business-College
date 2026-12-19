// B5 — Financial-control testing (admin).
import PortalShell from "../../components/portal/PortalShell";
import ControlTestingScreen from "../../components/portal/b5aud/ControlTestingScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B5ControlTestingPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ControlTestingScreen />
    </PortalShell>
  );
}
