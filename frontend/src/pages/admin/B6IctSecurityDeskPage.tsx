// B6 — ICT security desk (admin).
import PortalShell from "../../components/portal/PortalShell";
import IctSecurityDeskScreen from "../../components/portal/b6ict/IctSecurityDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6IctSecurityDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <IctSecurityDeskScreen />
    </PortalShell>
  );
}
